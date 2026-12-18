export const PostLoginEvent = { Output: 'post-login:output' } as const;
export enum PostLoginOutput {
    Status = 'status',
    Progress = 'progress',
    Navigate = 'navigate',
    Failed = 'failed',
}

export type PostLoginOutputEvent =
    | { readonly kind: PostLoginOutput.Status; readonly message: string }
    | { readonly kind: PostLoginOutput.Progress; readonly ratio: number }
    | { readonly kind: PostLoginOutput.Navigate; readonly route: string }
    | { readonly kind: PostLoginOutput.Failed; readonly error: unknown };