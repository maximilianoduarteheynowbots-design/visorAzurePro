

export interface WorkItemReference {
    id: number;
    url: string;
}

export interface WiqlResponse {
    workItems: WorkItemReference[];
}

export interface WorkItem {
    id: number;
    fields: {
        [key: string]: any;
        'System.Title': string;
        'System.State': string;
        'System.WorkItemType': string;
        'System.AssignedTo'?: {
            displayName: string;
            uniqueName: string;
        };
        'System.Parent'?: number;
        'System.Tags'?: string;
    };
    relations?: WorkItemRelation[];
    url: string;
}

export interface WorkItemBatchResponse {
    count: number;
    value: WorkItem[];
}

export interface WorkItemRelation {
    rel: string;
    url: string;
    attributes: {
        isLocked: boolean;
        name: string;
    };
}

export interface NavigationLevel {
    id: number; // 0 for root, otherwise parent work item ID
    title: string;
}

export interface Filters {
    type: string;
    state: string;
    assignee: string;
    tag: string;
}

export interface ChildTaskFilters {
    client: string;
    assignee: string;
    createdDateStart: string;
    createdDateEnd: string;
    targetDateStart: string;
    targetDateEnd: string;
}

export interface TaskSummary {
    estimated: number;
    invested: number;
}

export interface Comment {
    id: number;
    text: string;
    renderedText?: string;
    createdBy: {
        displayName: string;
        imageUrl?: string;
    };
    createdDate: string;
}

export interface CommentsResponse {
    count: number;
    comments: Comment[];
}