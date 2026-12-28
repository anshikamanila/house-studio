import type { AssetId } from '@house/model';
import type { StoredAsset } from '@house/persistence';
import { createContext } from 'react';

/** The open project's pictures, which stay available even if another tab deletes them. */
export const ImagesContext = createContext<Map<AssetId, StoredAsset>>(new Map());
