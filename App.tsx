


import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { PatInput } from './components/PatInput';
import { WorkItemViewer } from './components/WorkItemViewer';
import { getInitialWorkItems, getWorkItemDetails, getWorkItemComments, getDescendantHourSummary, getSingleTaskDescendantHourSummary, getDirectChildWorkItems } from './services/azureDevopsService';
import { type WorkItem, type NavigationLevel, type Filters, type TaskSummary, type Comment, type ChildTaskFilters } from './types';
import { WorkItemDetailModal } from './components/WorkItemDetailModal';
import { Dashboard } from './components/Dashboard';
import { DashboardFilter } from './components/DashboardFilter';
import { AllChildTasksViewer } from './components/AllChildTasksViewer';

const ITEMS_PER_PAGE = 9;

const getDefaultDateRange = () => {
    const today = new Date();
    // Day of week: Sunday = 0, Monday = 1, ..., Tuesday = 2, ...
    const dayOfWeek = today.getDay();
    const daysToSubtract = (dayOfWeek - 2 + 7) % 7;
    
    const lastTuesday = new Date(today);
    lastTuesday.setDate(today.getDate() - daysToSubtract);
    lastTuesday.setHours(0, 0, 0, 0);

    const endDate = new Date(lastTuesday);
    endDate.setDate(lastTuesday.getDate() + 7);

    return {
        startDate: lastTuesday.toISOString().split('T')[0],
        endDate: endDate.toISOString().split('T')[0]
    };
};

const getDashboardDefaultDateRange = () => {
    const today = new Date();
    const dayOfWeek = today.getDay(); // Sunday = 0, Monday = 1...
    const daysToSubtractForMonday = (dayOfWeek + 6) % 7;
    
    const monday = new Date(today);
    monday.setDate(today.getDate() - daysToSubtractForMonday);
    
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    return {
        startDate: monday.toISOString().split('T')[0],
        endDate: sunday.toISOString().split('T')[0],
    };
};


const App: React.FC = () => {
    const [pat, setPat] = useState<string>('');
    const [orgName, setOrgName] = useState<string>('');
    const [projectName, setProjectName] = useState<string>('');
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    const [navigationStack, setNavigationStack] = useState<NavigationLevel[]>([{ id: 0, title: 'Product Backlog Items' }]);
    const [workItemsCache, setWorkItemsCache] = useState<Map<number, WorkItem[]>>(new Map());
    const [currentItemId, setCurrentItemId] = useState<number>(0);
    const [filters, setFilters] = useState<Filters>({ type: 'all', state: 'all', assignee: 'all', tag: 'all' });
    const [searchTerm, setSearchTerm] = useState<string>('');
    const [currentPage, setCurrentPage] = useState<number>(1);
    const [taskSummaries, setTaskSummaries] = useState<Map<number, TaskSummary>>(new Map());

    const [selectedWorkItem, setSelectedWorkItem] = useState<WorkItem | null>(null);
    const [comments, setComments] = useState<Comment[]>([]);
    const [isModalLoading, setIsModalLoading] = useState<boolean>(false);
    const [modalError, setModalError] = useState<string | null>(null);

    const [globalHours, setGlobalHours] = useState<{ estimated: number; invested: number } | null>(null);
    const [isCalculatingHours, setIsCalculatingHours] = useState<boolean>(false);
    const [selectedPbiIds, setSelectedPbiIds] = useState<number[]>([]);
    const [dashboardDateRange, setDashboardDateRange] = useState(getDashboardDefaultDateRange);

    const [allChildTasks, setAllChildTasks] = useState<WorkItem[]>([]);
    const [isChildTasksLoading, setIsChildTasksLoading] = useState<boolean>(false);
    const [childTaskSummaries, setChildTaskSummaries] = useState<Map<number, TaskSummary>>(new Map());
    const [childTaskFilters, setChildTaskFilters] = useState<ChildTaskFilters>(() => {
        const { startDate, endDate } = getDefaultDateRange();
        return {
            client: 'all',
            assignee: 'all',
            createdDateStart: startDate,
            createdDateEnd: endDate,
            targetDateStart: '',
            targetDateEnd: '',
        };
    });

    const hasFetchedOnce = useMemo(() => workItemsCache.has(0), [workItemsCache]);
    const rootWorkItems = useMemo(() => workItemsCache.get(0) || [], [workItemsCache]);
    
    const resetFilters = useCallback(() => {
        setFilters({ type: 'all', state: 'all', assignee: 'all', tag: 'all' });
        setSearchTerm('');
        setCurrentPage(1);
    }, []);

    const fetchInitialItems = useCallback(async (details: { pat: string, orgName: string, projectName: string, rememberMe: boolean }) => {
        const { pat: token, orgName: name, projectName: project, rememberMe } = details;
        
        if (rememberMe) {
            localStorage.setItem('azureDevOpsCreds', JSON.stringify({ pat: token, orgName: name, projectName: project }));
        } else {
            localStorage.removeItem('azureDevOpsCreds');
        }

        setIsLoading(true);
        setError(null);
        setPat(token);
        setOrgName(name);
        setProjectName(project);
        
        try {
            const orgUrl = `https://dev.azure.com/${name}`;
            const items = await getInitialWorkItems(token, orgUrl, project);
            items.sort((a, b) => b.id - a.id);
            
            const newCache = new Map<number, WorkItem[]>();
            if (items.length === 0) {
                 setError("No se encontraron 'Product Backlog Items' en el proyecto especificado.");
                 newCache.set(0, []);
            } else {
                 newCache.set(0, items);
            }
            setWorkItemsCache(newCache);
            setCurrentItemId(0);
            setNavigationStack([{ id: 0, title: 'Product Backlog Items' }]);
            resetFilters();
            setSelectedPbiIds([]);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Ocurrió un error desconocido.');
            setPat(''); // Clear PAT on error so the form shows again
        } finally {
            setIsLoading(false);
        }
    }, [resetFilters]);

    useEffect(() => {
        const savedData = localStorage.getItem('azureDevOpsCreds');
        if (savedData) {
            const { pat, orgName, projectName } = JSON.parse(savedData);
            if (pat && orgName && projectName) {
                // Wrap in timeout to avoid React hydration issues with immediate state updates
                setTimeout(() => fetchInitialItems({ pat, orgName, projectName, rememberMe: true }), 0);
            }
        }
    }, [fetchInitialItems]);


    useEffect(() => {
        const calculateHours = async () => {
            if (!pat || !orgName || !projectName || !rootWorkItems || rootWorkItems.length === 0) {
                setGlobalHours(null);
                return;
            }

            setIsCalculatingHours(true);
            setGlobalHours(null);

            const idsToCalculate = selectedPbiIds.length > 0 ? selectedPbiIds : rootWorkItems.map(item => item.id);

            if (idsToCalculate.length === 0) {
                setGlobalHours({ estimated: 0, invested: 0 });
                setIsCalculatingHours(false);
                return;
            }

            try {
                const orgUrl = `https://dev.azure.com/${orgName}`;
                const summary = await getDescendantHourSummary(pat, orgUrl, projectName, idsToCalculate, dashboardDateRange);
                setGlobalHours(summary);
            } catch (e) {
                console.error("Error calculating global hours:", e);
                setGlobalHours({ estimated: 0, invested: 0 }); // Fallback
            } finally {
                setIsCalculatingHours(false);
            }
        };

        if (hasFetchedOnce) {
            calculateHours();
        }
    }, [pat, orgName, projectName, selectedPbiIds, rootWorkItems, hasFetchedOnce, dashboardDateRange]);

    useEffect(() => {
        const fetchChildTasks = async () => {
            if (!pat || !orgName || !projectName || rootWorkItems.length === 0) {
                setAllChildTasks([]);
                return;
            }
            setIsChildTasksLoading(true);
            try {
                const orgUrl = `https://dev.azure.com/${orgName}`;
                const parentIds = rootWorkItems.map(item => item.id);
                const tasks = await getDirectChildWorkItems(pat, orgUrl, projectName, parentIds);
                setAllChildTasks(tasks);
            } catch (err) {
                console.error("Failed to fetch child tasks:", err);
                // Optionally set an error state for this section
            } finally {
                setIsChildTasksLoading(false);
            }
        };

        if(hasFetchedOnce) {
            fetchChildTasks();
        }
    }, [pat, orgName, projectName, rootWorkItems, hasFetchedOnce]);

    const handleShowDetails = useCallback(async (item: WorkItem) => {
        setSelectedWorkItem(item);
        setIsModalLoading(true);
        setModalError(null);
        setComments([]);
        try {
            const orgUrl = `https://dev.azure.com/${orgName}`;
            const fetchedComments = await getWorkItemComments(pat, orgUrl, projectName, item.id);
            setComments(fetchedComments);
        } catch (err) {
            setModalError(err instanceof Error ? err.message : 'Error al cargar los comentarios.');
        } finally {
            setIsModalLoading(false);
        }
    }, [pat, orgName, projectName]);

    const handleNavigateToChildren = useCallback(async (item: WorkItem) => {
        setIsLoading(true);
        setError(null);

        try {
            const childRelations = item.relations?.filter(
                (rel) => rel.rel === 'System.LinkTypes.Hierarchy-Forward'
            ) || [];

            if (childRelations.length === 0) {
                setWorkItemsCache(new Map(workItemsCache.set(item.id, [])));
            } else if (!workItemsCache.has(item.id)) {
                 const orgUrl = `https://dev.azure.com/${orgName}`;
                 const childIds = childRelations.map((rel) => parseInt(rel.url.split('/').pop()!, 10));
                 const childItems = await getWorkItemDetails(pat, orgUrl, childIds);
                 setWorkItemsCache(new Map(workItemsCache.set(item.id, childItems)));
            }
           
            setNavigationStack([...navigationStack, { id: item.id, title: item.fields['System.Title'] }]);
            setCurrentItemId(item.id);
            resetFilters();
        // FIX: Replaced invalid arrow function syntax in `catch` with a standard block.
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Error al cargar los elementos hijos.');
        } finally {
            setIsLoading(false);
        }
    }, [pat, orgName, navigationStack, workItemsCache, resetFilters]);

    const handleNavigateFromTask = useCallback(async (item: WorkItem) => {
        setIsLoading(true);
        setError(null);

        const parentPbi = rootWorkItems.find(pbi => pbi.id === item.fields['System.Parent']);
        if (!parentPbi) {
            // Fallback for safety, though unlikely to be hit.
            await handleNavigateToChildren(item);
            return;
        }

        try {
            const childRelations = item.relations?.filter(
                (rel) => rel.rel === 'System.LinkTypes.Hierarchy-Forward'
            ) || [];

            if (childRelations.length === 0) {
                setWorkItemsCache(new Map(workItemsCache.set(item.id, [])));
            } else if (!workItemsCache.has(item.id)) {
                 const orgUrl = `https://dev.azure.com/${orgName}`;
                 const childIds = childRelations.map((rel) => parseInt(rel.url.split('/').pop()!, 10));
                 const childItems = await getWorkItemDetails(pat, orgUrl, childIds);
                 setWorkItemsCache(new Map(workItemsCache.set(item.id, childItems)));
            }
           
            const newStack = [
                { id: 0, title: 'Product Backlog Items' },
                { id: parentPbi.id, title: parentPbi.fields['System.Title'] },
                { id: item.id, title: item.fields['System.Title'] }
            ];
            
            setNavigationStack(newStack);
            setCurrentItemId(item.id);
            resetFilters();
        // FIX: Replaced invalid arrow function syntax in `catch` with a standard block.
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Error al cargar los elementos hijos.');
        } finally {
            setIsLoading(false);
        }
    }, [pat, orgName, workItemsCache, resetFilters, rootWorkItems, handleNavigateToChildren]);


    const handleBreadcrumbClick = useCallback((levelIndex: number) => {
        const newStack = navigationStack.slice(0, levelIndex + 1);
        const newCurrentItemId = newStack[newStack.length - 1].id;
        setNavigationStack(newStack);
        setCurrentItemId(newCurrentItemId);
        resetFilters();
    }, [navigationStack, resetFilters]);
    
    const handleReset = useCallback(() => {
        setPat('');
        setOrgName('');
        setProjectName('');
        localStorage.removeItem('azureDevOpsCreds');
        setWorkItemsCache(new Map());
        setNavigationStack([{ id: 0, title: 'Product Backlog Items' }]);
        setCurrentItemId(0);
        setError(null);
        resetFilters();
        setTaskSummaries(new Map());
        setGlobalHours(null);
        setIsCalculatingHours(false);
        setSelectedPbiIds([]);
        setDashboardDateRange(getDashboardDefaultDateRange());
        setAllChildTasks([]);
        setIsChildTasksLoading(false);
        const { startDate, endDate } = getDefaultDateRange();
        setChildTaskFilters({ client: 'all', assignee: 'all', createdDateStart: startDate, createdDateEnd: endDate, targetDateStart: '', targetDateEnd: '' });
        setChildTaskSummaries(new Map());
        setSearchTerm('');
        setCurrentPage(1);
    }, [resetFilters]);
    
    const handleFilterChange = useCallback((filterKey: keyof Filters, value: string) => {
        setFilters(prev => ({ ...prev, [filterKey]: value }));
        setCurrentPage(1);
    }, []);

    const handleSearchChange = useCallback((value: string) => {
        setSearchTerm(value);
        setCurrentPage(1);
    }, []);

    const handlePageChange = useCallback((page: number) => {
        setCurrentPage(page);
    }, []);

    const handleChildTaskFilterChange = useCallback((filterKey: keyof ChildTaskFilters, value: string) => {
        setChildTaskFilters(prev => ({ ...prev, [filterKey]: value }));
    }, []);

    const handleCloseModal = useCallback(() => {
        setSelectedWorkItem(null);
        setComments([]);
        setModalError(null);
    }, []);

    const handlePbiSelectionChange = useCallback((ids: number[]) => {
        setSelectedPbiIds(ids);
    }, []);

    const handleDashboardDateChange = useCallback((key: 'startDate' | 'endDate', value: string) => {
        setDashboardDateRange(prev => ({ ...prev, [key]: value }));
    }, []);

    const handleDashboardDateReset = useCallback(() => {
        setDashboardDateRange({ startDate: '', endDate: '' });
    }, []);

    const currentWorkItems = useMemo(() => workItemsCache.get(currentItemId) || [], [workItemsCache, currentItemId]);
    const isRootLevel = useMemo(() => navigationStack.length === 1, [navigationStack]);

    useEffect(() => {
        const calculateTaskSummaries = async () => {
            if (!pat || !orgName || !projectName || currentWorkItems.length === 0) {
                setTaskSummaries(new Map());
                return;
            }

            const tasks = currentWorkItems.filter(item => item.fields['System.WorkItemType'] === 'Task');
            if (tasks.length === 0) {
                setTaskSummaries(new Map());
                return;
            }

            try {
                const orgUrl = `https://dev.azure.com/${orgName}`;
                const summaryPromises = tasks.map(async (task) => {
                    const ownEstimated = (typeof task.fields['Custom.Horasestimadasdetarea'] === 'number') ? task.fields['Custom.Horasestimadasdetarea'] : 0;
                    
                    const descendantSummary = await getSingleTaskDescendantHourSummary(pat, orgUrl, projectName, task.id);
                    
                    return {
                        id: task.id,
                        summary: {
                            estimated: ownEstimated + descendantSummary.estimated,
                            invested: descendantSummary.invested,
                        }
                    };
                });
                
                const resolvedSummaries = await Promise.all(summaryPromises);
                const newSummaries = new Map<number, TaskSummary>();
                for (const { id, summary } of resolvedSummaries) {
                    newSummaries.set(id, summary);
                }

                setTaskSummaries(newSummaries);
            } catch (e) {
                console.error("Failed to fetch descendant details for hour calculation:", e);
                setTaskSummaries(new Map());
            }
        };

        calculateTaskSummaries();
    }, [currentWorkItems, pat, orgName, projectName]);

     useEffect(() => {
        const calculateChildTaskSummaries = async () => {
            if (!pat || !orgName || !projectName || allChildTasks.length === 0) {
                setChildTaskSummaries(new Map());
                return;
            }

            const tasks = allChildTasks.filter(item => item.fields['System.WorkItemType'] === 'Task');
            if (tasks.length === 0) {
                setChildTaskSummaries(new Map());
                return;
            }
            
            // Clear previous summaries to avoid showing stale data during recalculation.
            setChildTaskSummaries(new Map());

            try {
                const orgUrl = `https://dev.azure.com/${orgName}`;
                const BATCH_SIZE = 20; // Process tasks in chunks to avoid too many concurrent requests.
                const allSummaries = new Map<number, TaskSummary>();

                for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
                    const batch = tasks.slice(i, i + BATCH_SIZE);
                    const summaryPromises = batch.map(async (task) => {
                        try {
                            const ownEstimated = (typeof task.fields['Custom.Horasestimadasdetarea'] === 'number') ? task.fields['Custom.Horasestimadasdetarea'] : 0;
                            const descendantSummary = await getSingleTaskDescendantHourSummary(pat, orgUrl, projectName, task.id);
                            
                            return {
                                id: task.id,
                                summary: {
                                    estimated: ownEstimated + descendantSummary.estimated,
                                    invested: descendantSummary.invested,
                                }
                            };
                        } catch (taskError) {
                            console.error(`Failed to calculate summary for task #${task.id}:`, taskError);
                            return null; // Return null for failed tasks to not crash the whole batch.
                        }
                    });
                    
                    const resolvedSummaries = await Promise.all(summaryPromises);
                    
                    for (const result of resolvedSummaries) {
                        if (result) { // Only add summary if the fetch was successful
                            allSummaries.set(result.id, result.summary);
                        }
                    }
                    
                    // Update state after each batch so the UI updates gradually.
                    setChildTaskSummaries(new Map(allSummaries));
                }
            } catch (e) {
                // This top-level catch might not be hit if individual promises are caught,
                // but it's good for safety.
                console.error("Failed to fetch descendant details for child task hour calculation:", e);
                setChildTaskSummaries(new Map()); // Clear on major failure
            }
        };

        calculateChildTaskSummaries();
    }, [allChildTasks, pat, orgName, projectName]);


    const availableTypes = useMemo(() => [...new Set(currentWorkItems.map(item => item.fields['System.WorkItemType']))].sort(), [currentWorkItems]);
    const availableStates = useMemo(() => [...new Set(currentWorkItems.map(item => item.fields['System.State']))].sort(), [currentWorkItems]);
    const availableAssignees = useMemo(() => [...new Set(currentWorkItems.map(item => item.fields['System.AssignedTo']?.displayName).filter(Boolean) as string[])].sort(), [currentWorkItems]);
    const availableTags = useMemo(() => {
        const allTags = new Set<string>();
        currentWorkItems.forEach(item => {
            item.fields['System.Tags']?.split('; ').forEach(tag => {
                if (tag.trim()) allTags.add(tag.trim());
            });
        });
        return [...allTags].sort();
    }, [currentWorkItems]);

    const filteredWorkItems = useMemo(() => {
        const lowercasedSearchTerm = searchTerm.toLowerCase();
        return currentWorkItems.filter(item => {
            const typeMatch = filters.type === 'all' || item.fields['System.WorkItemType'] === filters.type;
            const stateMatch = filters.state === 'all' || item.fields['System.State'] === filters.state;
            const assigneeMatch = filters.assignee === 'all' || item.fields['System.AssignedTo']?.displayName === filters.assignee;
            const tags = item.fields['System.Tags']?.split('; ').map(t => t.trim()) || [];
            const tagMatch = filters.tag === 'all' || tags.includes(filters.tag);

            const searchMatch = !searchTerm || (
                item.id.toString().includes(lowercasedSearchTerm) ||
                item.fields['System.Title'].toLowerCase().includes(lowercasedSearchTerm) ||
                (item.fields['System.Tags'] && item.fields['System.Tags'].toLowerCase().includes(lowercasedSearchTerm))
            );

            return typeMatch && stateMatch && assigneeMatch && tagMatch && searchMatch;
        });
    }, [currentWorkItems, filters, searchTerm]);

    const totalFilteredItems = filteredWorkItems.length;
    const totalPages = Math.ceil(totalFilteredItems / ITEMS_PER_PAGE);
    const paginatedWorkItems = useMemo(() => {
        if (!isRootLevel) return filteredWorkItems;
        const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
        return filteredWorkItems.slice(startIndex, startIndex + ITEMS_PER_PAGE);
    }, [filteredWorkItems, currentPage, isRootLevel]);


    const renderContent = () => {
        if (isLoading && !hasFetchedOnce) {
            return <PatInput onSubmit={fetchInitialItems} isLoading={true} error={null} />;
        }

        if (!hasFetchedOnce) {
            return <PatInput onSubmit={fetchInitialItems} isLoading={isLoading} error={error} />;
        }
        
        if (isRootLevel) {
            const isDashboardDateFilterActive = !!(dashboardDateRange.startDate || dashboardDateRange.endDate);
            return (
                <>
                    {rootWorkItems.length > 0 && (
                        <div className="mb-6">
                           <DashboardFilter 
                                rootWorkItems={rootWorkItems}
                                selectedIds={selectedPbiIds}
                                onSelectionChange={handlePbiSelectionChange}
                                dateRange={dashboardDateRange}
                                onDateChange={handleDashboardDateChange}
                                onDateReset={handleDashboardDateReset}
                           />
                        </div>
                    )}
                    <Dashboard 
                        rootWorkItems={rootWorkItems}
                        globalHours={globalHours}
                        isCalculatingHours={isCalculatingHours}
                        isDateFilterActive={isDashboardDateFilterActive}
                    />
                    <div className="mt-8">
                        <h2 className="text-2xl font-bold mb-4 text-gray-800 dark:text-gray-100">
                           Product Backlog Items del Proyecto
                        </h2>
                        <WorkItemViewer
                            isLoading={isLoading}
                            error={error}
                            workItems={paginatedWorkItems}
                            totalItemsCount={totalFilteredItems}
                            navigationStack={navigationStack}
                            onShowDetails={handleShowDetails}
                            onNavigateToChildren={handleNavigateToChildren}
                            onBreadcrumbClick={handleBreadcrumbClick}
                            filters={filters}
                            onFilterChange={handleFilterChange}
                            availableTypes={availableTypes}
                            availableStates={availableStates}
                            availableAssignees={availableAssignees}
                            taskSummaries={taskSummaries}
                            searchTerm={searchTerm}
                            onSearchChange={handleSearchChange}
                            availableTags={availableTags}
                            currentPage={currentPage}
                            totalPages={totalPages}
                            onPageChange={handlePageChange}
                        />
                    </div>
                    <div className="mt-10">
                         <h2 className="text-2xl font-bold mb-4 text-gray-800 dark:text-gray-100">
                           Resumen de Tareas del Proyecto
                        </h2>
                        <AllChildTasksViewer
                            tasks={allChildTasks}
                            isLoading={isChildTasksLoading}
                            onShowDetails={handleShowDetails}
                            onNavigateToChildren={handleNavigateFromTask}
                            filters={childTaskFilters}
                            onFilterChange={handleChildTaskFilterChange}
                            rootItems={rootWorkItems}
                            taskSummaries={childTaskSummaries}
                        />
                    </div>
                </>
            );
        }

        return (
             <WorkItemViewer
                isLoading={isLoading}
                error={error}
                workItems={filteredWorkItems}
                totalItemsCount={currentWorkItems.length}
                navigationStack={navigationStack}
                onShowDetails={handleShowDetails}
                onNavigateToChildren={handleNavigateToChildren}
                onBreadcrumbClick={handleBreadcrumbClick}
                filters={filters}
                onFilterChange={handleFilterChange}
                availableTypes={availableTypes}
                availableStates={availableStates}
                availableAssignees={availableAssignees}
                taskSummaries={taskSummaries}
                searchTerm={searchTerm}
                onSearchChange={handleSearchChange}
                availableTags={availableTags}
            />
        );
    }

    return (
        <div className="min-h-screen text-light-text dark:text-dark-text p-4 sm:p-6 md:p-8">
            <div className="max-w-7xl mx-auto">
                <header className="flex justify-between items-center mb-6">
                    <h1 className="text-2xl sm:text-3xl font-bold text-brand-primary">
                        Visor de Tareas de Azure DevOps
                    </h1>
                     {hasFetchedOnce && (
                        <button
                            onClick={handleReset}
                            className="bg-red-500 hover:bg-red-600 text-white font-bold py-2 px-4 rounded-lg transition-colors duration-200"
                        >
                            Reiniciar
                        </button>
                    )}
                </header>
                
                {renderContent()}

            </div>
             {selectedWorkItem && (
                <WorkItemDetailModal
                    item={selectedWorkItem}
                    comments={comments}
                    isLoading={isModalLoading}
                    error={modalError}
                    onClose={handleCloseModal}
                />
            )}
        </div>
    );
};

export default App;