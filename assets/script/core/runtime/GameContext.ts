import type { AssetService } from '../asset/AssetService';
import type { SessionAssetService } from '../asset/SessionAssetService';
import type { ConfigService } from '../config/ConfigService';
import type { NetworkTransport } from '../network/NetworkTransport';
import type { ICallbackOwnerRegistry } from './CallbackOwner';

export interface GameContext {
    readonly assets: AssetService;
    readonly sessionAssets: SessionAssetService;
    readonly configs: ConfigService;
    readonly network: NetworkTransport;
    readonly callbackOwners?: ICallbackOwnerRegistry;
}
