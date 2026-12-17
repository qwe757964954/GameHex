export interface ICallbackOwnerRegistry {
    addCallerCleanup(owner: object, cleanup: () => void): () => void;
    removeCallerListener(owner: object): void;
}
