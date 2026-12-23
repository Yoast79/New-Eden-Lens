import { contextBridge, ipcRenderer } from 'electron';
import type { SdeImportProgress } from '@shared/types/esi';
import type { AppSettings, ElectronBridgeApi, EsiRequestOptions } from '@shared/types/ipc';
import type { ModuleConfigRecord } from '@shared/types/module';
import type {
  KillWatchlistRow,
  KillmailRow,
  IntelTrackerAlertEvent,
  IndustryCalculationRequest
} from '@shared/types/modules-data';

const bridgeApi: ElectronBridgeApi = {
  app: {
    getSettings: () => ipcRenderer.invoke('app:getSettings'),
    updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('app:updateSettings', patch),
    getModuleConfigs: () => ipcRenderer.invoke('app:getModuleConfigs'),
    saveModuleConfigs: (configs: ModuleConfigRecord[]) =>
      ipcRenderer.invoke('app:saveModuleConfigs', configs),
    notify: (title: string, body: string) => ipcRenderer.invoke('app:notify', title, body),
    openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
    setFullScreen: (enabled: boolean) => ipcRenderer.invoke('app:setFullScreen', enabled),
    openPopout: () => ipcRenderer.invoke('app:openPopout'),
    closePopout: () => ipcRenderer.invoke('app:closePopout'),
    setPopoutOptions: (opts) => ipcRenderer.invoke('app:setPopoutOptions', opts),
    submitFeedback: (input) => ipcRenderer.invoke('app:submitFeedback', input),
    logError: (source, message) => ipcRenderer.invoke('app:logError', source, message),
    checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates')
  },
  auth: {
    listAccounts: () => ipcRenderer.invoke('auth:listAccounts'),
    createAccount: (label: string) => ipcRenderer.invoke('auth:createAccount', label),
    renameAccount: (accountId: number, label: string) =>
      ipcRenderer.invoke('auth:renameAccount', accountId, label),
    deleteAccount: (accountId: number) => ipcRenderer.invoke('auth:deleteAccount', accountId),
    assignCharacterAccount: (characterId: number, accountId: number | null) =>
      ipcRenderer.invoke('auth:assignCharacterAccount', characterId, accountId),
    listCharacters: () => ipcRenderer.invoke('auth:listCharacters'),
    loginPkce: (scopes?: string[], accountId?: number | null) =>
      ipcRenderer.invoke('auth:loginPkce', scopes, accountId),
    removeCharacter: (characterId: number) => ipcRenderer.invoke('auth:removeCharacter', characterId),
    setDefaultCharacter: (characterId: number) =>
      ipcRenderer.invoke('auth:setDefaultCharacter', characterId),
    setMainCharacter: (characterId: number) =>
      ipcRenderer.invoke('auth:setMainCharacter', characterId),
    updateCharacterMeta: (characterId: number, patch: { description?: string; accentColor?: string }) =>
      ipcRenderer.invoke('auth:updateCharacterMeta', characterId, patch),
    refreshCharacter: (characterId: number) =>
      ipcRenderer.invoke('auth:refreshCharacter', characterId),
    clearSsoSession: () => ipcRenderer.invoke('auth:clearSsoSession')
  },
  esi: {
    request: async (path: string, options?: EsiRequestOptions) => {
      const res = await ipcRenderer.invoke('esi:request', path, options);
      if (res && typeof res === 'object' && '__esiEnvelope' in res) {
        if (res.ok) return res.data;
        throw new Error(res.error || 'ESI request failed');
      }
      return res;
    },
    getStatus: () => ipcRenderer.invoke('esi:getStatus'),
    syncCharacterSnapshot: (characterId: number) =>
      ipcRenderer.invoke('esi:syncCharacterSnapshot', characterId)
  },
  sde: {
    getStatus: () => ipcRenderer.invoke('sde:getStatus'),
    importFuzzwork: () => ipcRenderer.invoke('sde:importFuzzwork'),
    checkUpdate: () => ipcRenderer.invoke('sde:checkUpdate'),
    importLocalSqlite: () => ipcRenderer.invoke('sde:importLocalSqlite'),
    searchTypes: (query: string, limit?: number) =>
      ipcRenderer.invoke('sde:searchTypes', query, limit),
    getStationsByCorps: (corpIds: number[]) =>
      ipcRenderer.invoke('sde:getStationsByCorps', corpIds),
    getJumpsFromSystem: (originSystemId: number, targetSystemIds: number[]) =>
      ipcRenderer.invoke('sde:getJumpsFromSystem', originSystemId, targetSystemIds),
    lookupTypesByNames: (names: string[]) =>
      ipcRenderer.invoke('sde:lookupTypesByNames', names),
    searchSystems: (query: string, limit?: number) =>
      ipcRenderer.invoke('sde:searchSystems', query, limit),
    onImportProgress: (cb: (progress: SdeImportProgress) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, data: SdeImportProgress) => cb(data);
      ipcRenderer.on('sde:import-progress', listener);
      return () => ipcRenderer.removeListener('sde:import-progress', listener);
    }
  },
  clipboard: {
    readText: () => ipcRenderer.invoke('clipboard:readText'),
    writeText: (text: string) => ipcRenderer.invoke('clipboard:writeText', text),
    onClipboardChanged: (cb: (text: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, text: string) => cb(text);
      ipcRenderer.on('clipboard:changed', listener);
      return () => ipcRenderer.removeListener('clipboard:changed', listener);
    }
  },
  db: {
    getCharacterWalletHistory: (characterId: number | null) =>
      ipcRenderer.invoke('db:getCharacterWalletHistory', characterId),
    getCharacterSkills: (characterId: number) =>
      ipcRenderer.invoke('db:getCharacterSkills', characterId)
  },
  market: {
    getQuotesForTypes: (regionId: number, typeIds: number[]) =>
      ipcRenderer.invoke('market:getQuotesForTypes', regionId, typeIds),
    getHistory: (regionId: number, typeId: number) =>
      ipcRenderer.invoke('market:getHistory', regionId, typeId),
    listInvestments: (characterId: number | null) =>
      ipcRenderer.invoke('market:listInvestments', characterId),
    addInvestment: (input) => ipcRenderer.invoke('market:addInvestment', input),
    markInvestmentSold: (id: number, soldPrice: number) =>
      ipcRenderer.invoke('market:markInvestmentSold', id, soldPrice),
    deleteInvestment: (id: number) => ipcRenderer.invoke('market:deleteInvestment', id),
    getLpOffers: (corporationId: number, regionId: number) =>
      ipcRenderer.invoke('market:getLpOffers', corporationId, regionId),
    buildLpIndex: () => ipcRenderer.invoke('market:buildLpIndex'),
    findStoresForType: (typeId: number, regionId: number) =>
      ipcRenderer.invoke('market:findStoresForType', typeId, regionId),
    searchLpItems: (query: string, limit?: number) =>
      ipcRenderer.invoke('market:searchLpItems', query, limit),
    getCharacterLp: (characterId: number) => ipcRenderer.invoke('market:getCharacterLp', characterId),
    listNpcCorporations: () => ipcRenderer.invoke('market:listNpcCorporations'),
    getCharacterOrders: (characterId: number | null, forceRefresh?: boolean) =>
      ipcRenderer.invoke('market:getCharacterOrders', characterId, forceRefresh),
    getCharacterContracts: (characterId: number | null, forceRefresh?: boolean) =>
      ipcRenderer.invoke('market:getCharacterContracts', characterId, forceRefresh),
    getContractDetails: (characterId: number, contractId: number, contractType: string) =>
      ipcRenderer.invoke('market:getContractDetails', characterId, contractId, contractType)
  },
  killboard: {
    startStream: () => ipcRenderer.invoke('killboard:startStream'),
    stopStream: () => ipcRenderer.invoke('killboard:stopStream'),
    isRunning: () => ipcRenderer.invoke('killboard:isRunning'),
    getRecent: (limit?: number, search?: string, groupId?: number | null) =>
      ipcRenderer.invoke('killboard:getRecent', limit, search, groupId),
    listGroups: () => ipcRenderer.invoke('killboard:listGroups'),
    saveGroup: (input) => ipcRenderer.invoke('killboard:saveGroup', input),
    deleteGroup: (id: number) => ipcRenderer.invoke('killboard:deleteGroup', id),
    setPopoutGroup: (id: number | null, active?: boolean) =>
      ipcRenderer.invoke('killboard:setPopoutGroup', id, active),
    resolveEntityNames: (kind, query) =>
      ipcRenderer.invoke('killboard:resolveEntityNames', kind, query),
    lookupEntity: (kind, entityId, mode, page, pageSize) =>
      ipcRenderer.invoke('killboard:lookupEntity', kind, entityId, mode, page, pageSize),
    listWatchlists: () => ipcRenderer.invoke('killboard:listWatchlists'),
    addWatchlist: (input) => ipcRenderer.invoke('killboard:addWatchlist', input),
    removeWatchlist: (id: number) => ipcRenderer.invoke('killboard:removeWatchlist', id),
    onNewKill: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, data: KillmailRow) => cb(data);
      ipcRenderer.on('killboard:new-kill', listener);
      return () => ipcRenderer.removeListener('killboard:new-kill', listener);
    },
    onPopoutGroupChanged: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, groupId: number | null) => cb(groupId);
      ipcRenderer.on('killboard:popout-group-changed', listener);
      return () => ipcRenderer.removeListener('killboard:popout-group-changed', listener);
    }
  },
  fitting: {
    simulate: (shipTypeId, items, characterId, options) =>
      ipcRenderer.invoke('fitting:simulate', shipTypeId, items, characterId, options),
    browseModules: (tab, query, shipTypeId, hullRestricted, fittedTypeIds) =>
      ipcRenderer.invoke('fitting:browseModules', tab, query, shipTypeId, hullRestricted, fittedTypeIds),
    parseEft: (rawText) => ipcRenderer.invoke('fitting:parseEft', rawText),
    list: (characterId, scope) => ipcRenderer.invoke('fitting:list', characterId, scope),
    save: (input) => ipcRenderer.invoke('fitting:save', input),
    delete: (id, characterId, scope) => ipcRenderer.invoke('fitting:delete', id, characterId, scope),
    getPilotClones: (characterId, forceRefresh) =>
      ipcRenderer.invoke('fitting:getPilotClones', characterId, forceRefresh),
    resolveImplants: (typeIds) => ipcRenderer.invoke('fitting:resolveImplants', typeIds),
    syncFromEsi: (characterId) => ipcRenderer.invoke('fitting:syncFromEsi', characterId),
    pushToEsi: (characterId, fit) => ipcRenderer.invoke('fitting:pushToEsi', characterId, fit)
  },
  fleets: {
    list: () => ipcRenderer.invoke('fleets:list'),
    create: (name, description) => ipcRenderer.invoke('fleets:create', name, description),
    delete: (id) => ipcRenderer.invoke('fleets:delete', id),
    addMember: (input) => ipcRenderer.invoke('fleets:addMember', input),
    removeMember: (memberId) => ipcRenderer.invoke('fleets:removeMember', memberId),
    update: (id, name, description) => ipcRenderer.invoke('fleets:update', id, name, description),
    duplicate: (id) => ipcRenderer.invoke('fleets:duplicate', id),
    updateMember: (memberId, input) => ipcRenderer.invoke('fleets:updateMember', memberId, input)
  },
  assets: {
    list: (characterId, includeCorp) => ipcRenderer.invoke('assets:list', characterId, includeCorp),
    sync: (characterId, includeCorp) => ipcRenderer.invoke('assets:sync', characterId, includeCorp),
    syncCorp: (corporationId) => ipcRenderer.invoke('assets:syncCorp', corporationId ?? null)
  },
  analytics: {
    getPilotAnalytics: (characterId) => ipcRenderer.invoke('analytics:getPilotAnalytics', characterId),
    getWalletJournal: (characterId) => ipcRenderer.invoke('analytics:getWalletJournal', characterId),
    getOrgSummaries: () => ipcRenderer.invoke('analytics:getOrgSummaries'),
    getCorpAllianceDetail: (characterId) =>
      ipcRenderer.invoke('analytics:getCorpAllianceDetail', characterId),
    getAllCorporations: () => ipcRenderer.invoke('analytics:getAllCorporations'),
    listAccessibleCorpWallets: () => ipcRenderer.invoke('analytics:listAccessibleCorpWallets'),
    getCorpWalletJournal: (corporationId, characterId, division) =>
      ipcRenderer.invoke('analytics:getCorpWalletJournal', corporationId, characterId, division),
    onProgress: (cb) => {
      const listener = (
        _e: unknown,
        p: { pct: number; label: string; scope?: 'pilot' | 'org' }
      ) => cb(p);
      ipcRenderer.on('analytics:progress', listener);
      return () => ipcRenderer.removeListener('analytics:progress', listener);
    }
  },
  mail: {
    getMailbox: (characterId, forceRefresh) =>
      ipcRenderer.invoke('mail:getMailbox', characterId, forceRefresh),
    getUnreadCount: (characterId) => ipcRenderer.invoke('mail:getUnreadCount', characterId),
    readMail: (characterId, mailId) => ipcRenderer.invoke('mail:readMail', characterId, mailId),
    setReadStatus: (characterId, mailId, read) =>
      ipcRenderer.invoke('mail:setReadStatus', characterId, mailId, read),
    markAllRead: (characterId) => ipcRenderer.invoke('mail:markAllRead', characterId),
    deleteMail: (characterId, mailId) => ipcRenderer.invoke('mail:deleteMail', characterId, mailId),
    deleteMails: (items) => ipcRenderer.invoke('mail:deleteMails', items),
    sendMail: (characterId, input) => ipcRenderer.invoke('mail:sendMail', characterId, input),
    onProgress: (cb) => {
      const listener = (_e: unknown, p: { pct: number; label: string }) => cb(p);
      ipcRenderer.on('mail:progress', listener);
      return () => ipcRenderer.removeListener('mail:progress', listener);
    }
  },
  calendar: {
    getCalendar: (characterId, forceRefresh) =>
      ipcRenderer.invoke('calendar:getCalendar', characterId, forceRefresh),
    addAppEvent: (input) => ipcRenderer.invoke('calendar:addAppEvent', input),
    deleteAppEvent: (appEventId) => ipcRenderer.invoke('calendar:deleteAppEvent', appEventId)
  },
  standings: {
    getOverview: (forceRefresh) => ipcRenderer.invoke('standings:getOverview', forceRefresh),
    writeStanding: (input) => ipcRenderer.invoke('standings:writeStanding', input),
    deleteGameContact: (characterId, targetId) =>
      ipcRenderer.invoke('standings:deleteGameContact', characterId, targetId),
    saveNote: (targetId, notes) => ipcRenderer.invoke('standings:saveNote', targetId, notes)
  },
  wh: {
    listMaps: () => ipcRenderer.invoke('wh:listMaps'),
    getMapState: (mapId) => ipcRenderer.invoke('wh:getMapState', mapId),
    addNode: (mapId, solarSystemId, posX, posY) =>
      ipcRenderer.invoke('wh:addNode', mapId, solarSystemId, posX, posY),
    updateNodePosition: (mapId, solarSystemId, posX, posY) =>
      ipcRenderer.invoke('wh:updateNodePosition', mapId, solarSystemId, posX, posY),
    updateEdgeStatus: (edgeId, patch) => ipcRenderer.invoke('wh:updateEdgeStatus', edgeId, patch),
    saveSignatures: (mapId, solarSystemId, entries) =>
      ipcRenderer.invoke('wh:saveSignatures', mapId, solarSystemId, entries),
    pollLocations: (mapId, characterId) =>
      ipcRenderer.invoke('wh:pollLocations', mapId, characterId),
    clearMap: (mapId) => ipcRenderer.invoke('wh:clearMap', mapId),
    fetchTheraTurnur: (originSystemId?: number | null) =>
      ipcRenderer.invoke('wh:fetchTheraTurnur', originSystemId)
  },
  hitDetector: {
    start: (dir?: string) => ipcRenderer.invoke('hitDetector:start', dir),
    stop: () => ipcRenderer.invoke('hitDetector:stop'),
    getStatus: () => ipcRenderer.invoke('hitDetector:getStatus'),
    focusClient: (characterName: string) =>
      ipcRenderer.invoke('hitDetector:focusClient', characterName),
    getSourceId: (characterName: string) =>
      ipcRenderer.invoke('hitDetector:getSourceId', characterName),
    dwmSync: (
      slots: Array<{
        key: string;
        characterName: string;
        rect: { left: number; top: number; right: number; bottom: number };
        crop?: { x: number; y: number; w: number; h: number };
      }>
    ) => ipcRenderer.invoke('hitDetector:dwmSync', slots),
    dwmClear: () => ipcRenderer.invoke('hitDetector:dwmClear'),
    captureClient: (characterName: string, crop?: { x: number; y: number; w: number; h: number }) =>
      ipcRenderer.invoke('hitDetector:captureClient', characterName, crop),
    onHit: (handler) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: Parameters<typeof handler>[0]) =>
        handler(payload);
      ipcRenderer.on('hitDetector:hit', listener);
      return () => {
        ipcRenderer.removeListener('hitDetector:hit', listener);
      };
    }
  },
  intelTracker: {
    start: () => ipcRenderer.invoke('intelTracker:start'),
    stop: () => ipcRenderer.invoke('intelTracker:stop'),
    isRunning: () => ipcRenderer.invoke('intelTracker:isRunning'),
    getLogDir: () => ipcRenderer.invoke('intelTracker:getLogDir'),
    selectLogDir: () => ipcRenderer.invoke('intelTracker:selectLogDir'),
    readGamelogStats: (folder: string, sinceMs: number) =>
      ipcRenderer.invoke('intelTracker:readGamelogStats', folder, sinceMs),
    setNotifyEnabled: (enabled) => ipcRenderer.invoke('intelTracker:setNotifyEnabled', enabled),
    setMaxJumps: (jumps) => ipcRenderer.invoke('intelTracker:setMaxJumps', jumps),
    setWatches: (watches) => ipcRenderer.invoke('intelTracker:setWatches', watches),
    setSetups: (setups) => ipcRenderer.invoke('intelTracker:setSetups', setups),
    listChannels: () => ipcRenderer.invoke('intelTracker:listChannels'),
    setChannels: (channels) => ipcRenderer.invoke('intelTracker:setChannels', channels),
    setActiveSystemId: (systemId) => ipcRenderer.invoke('intelTracker:setActiveSystemId', systemId),
    setCharacterSystemId: (characterId, systemId) =>
      ipcRenderer.invoke('intelTracker:setCharacterSystemId', characterId, systemId),
    getRecentEvents: () => ipcRenderer.invoke('intelTracker:getRecentEvents'),
    clearEvents: () => ipcRenderer.invoke('intelTracker:clearEvents'),
    dismissEvent: (id) => ipcRenderer.invoke('intelTracker:dismissEvent', id),
    onEvent: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, data: IntelTrackerAlertEvent) => cb(data);
      ipcRenderer.on('intelTracker:event', listener);
      return () => ipcRenderer.removeListener('intelTracker:event', listener);
    },
    onEventsSync: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, data: IntelTrackerAlertEvent[]) => cb(data);
      ipcRenderer.on('intelTracker:events-sync', listener);
      return () => ipcRenderer.removeListener('intelTracker:events-sync', listener);
    }
  },
  skills: {
    resolveRequirements: (
      targets: Array<{ typeId: number; targetLevel?: number }>,
      characterId: number | null
    ) => ipcRenderer.invoke('skills:resolveRequirements', targets, characterId),
    syncAttributesAndImplants: (characterId: number) =>
      ipcRenderer.invoke('skills:syncAttributesAndImplants', characterId),
    getSkillMonitor: (characterId: number) => ipcRenderer.invoke('skills:getSkillMonitor', characterId)
  },
  mining: {
    syncLedger: (characterId: number, regionId: number) =>
      ipcRenderer.invoke('mining:syncLedger', characterId, regionId),
    getLiveStatus: () => ipcRenderer.invoke('mining:getLiveStatus'),
    startLogWatcher: (customDir?: string, regionId?: number) =>
      ipcRenderer.invoke('mining:startLogWatcher', customDir, regionId),
    stopLogWatcher: () => ipcRenderer.invoke('mining:stopLogWatcher'),
    clearLive: () => ipcRenderer.invoke('mining:clearLive'),
    pickLogDir: () => ipcRenderer.invoke('mining:pickLogDir'),
    onLiveUpdate: (cb: (status: any) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, status: any) => cb(status);
      ipcRenderer.on('mining:liveUpdate', listener);
      return () => {
        ipcRenderer.removeListener('mining:liveUpdate', listener);
      };
    }
  },
  industry: {
    searchBlueprints: (query: string, limit?: number) =>
      ipcRenderer.invoke('industry:searchBlueprints', query, limit),
    calculate: (req: IndustryCalculationRequest) => ipcRenderer.invoke('industry:calculate', req),
    getSystemCostIndex: (solarSystemId: number) =>
      ipcRenderer.invoke('industry:getSystemCostIndex', solarSystemId),
    listOwnedBlueprints: (
      characterId: number | null,
      includeCorp?: boolean,
      options?: { corporationId?: number | null; corpOnly?: boolean }
    ) => ipcRenderer.invoke('industry:listOwnedBlueprints', characterId, includeCorp, options),
    listCharacterJobs: (
      characterId: number | null,
      includeCorp?: boolean,
      options?: { corporationId?: number | null; corpOnly?: boolean }
    ) => ipcRenderer.invoke('industry:listCharacterJobs', characterId, includeCorp, options)
  },
  planetary: {
    getOverview: (characterId: number | null, regionId: number, pocoTaxPct: number) =>
      ipcRenderer.invoke('planetary:getOverview', characterId, regionId, pocoTaxPct)
  },
  nav: {
    listRegions: () => ipcRenderer.invoke('nav:listRegions'),
    getFleetLocations: (characterId: number) => ipcRenderer.invoke('nav:getFleetLocations', characterId),
    getSystemStations: (solarSystemId: number, characterId?: number | null) =>
      ipcRenderer.invoke('nav:getSystemStations', solarSystemId, characterId),
    scanRegionStations: (regionId: number, characterId?: number | null) =>
      ipcRenderer.invoke('nav:scanRegionStations', regionId, characterId),
    scanStationsWithinJumps: (originSystemId: number, maxJumps: number) =>
      ipcRenderer.invoke('nav:scanStationsWithinJumps', originSystemId, maxJumps),
    getMapData: (regionId: number | null) => ipcRenderer.invoke('nav:getMapData', regionId),
    syncSystemActivity: () => ipcRenderer.invoke('nav:syncSystemActivity'),
    saveSystemNote: (input) => ipcRenderer.invoke('nav:saveSystemNote', input),
    setAutopilotWaypoint: (characterId, destinationId, clearOtherWaypoints, addToBeginning) =>
      ipcRenderer.invoke(
        'nav:setAutopilotWaypoint',
        characterId,
        destinationId,
        clearOtherWaypoints,
        addToBeginning
      ),
    findRoute: (req) => ipcRenderer.invoke('nav:findRoute', req),
    calculateRouteEta: (req) => ipcRenderer.invoke('nav:calculateRouteEta', req),
    findCynoSystems: (req) => ipcRenderer.invoke('nav:findCynoSystems', req),
    findCynoRoute: (req) => ipcRenderer.invoke('nav:findCynoRoute', req),
    resolveRouteShareCode: (input) => ipcRenderer.invoke('nav:resolveRouteShareCode', input),
    listJumpGates: () => ipcRenderer.invoke('nav:listJumpGates'),
    importJumpGatesText: (rawText) => ipcRenderer.invoke('nav:importJumpGatesText', rawText),
    deleteJumpGate: (id) => ipcRenderer.invoke('nav:deleteJumpGate', id),
    listSavedRoutes: () => ipcRenderer.invoke('nav:listSavedRoutes'),
    saveRoute: (input) => ipcRenderer.invoke('nav:saveRoute', input),
    renameRoute: (id, name, description) =>
      ipcRenderer.invoke('nav:renameRoute', id, name, description),
    deleteRoute: (id) => ipcRenderer.invoke('nav:deleteRoute', id)
  },
  intel: {
    analyzeDScan: (entries) => ipcRenderer.invoke('intel:analyzeDScan', entries),
    analyzeLocalPilots: (pilotNames, activeCharacterId) =>
      ipcRenderer.invoke('intel:analyzeLocalPilots', pilotNames, activeCharacterId),
    onPilotStatsUpdated: (cb) => {
      const listener = (
        _e: Electron.IpcRendererEvent,
        payload: { characterId: number; dangerRatio: number | null; shipsDestroyed: number | null }
      ) => cb(payload);
      ipcRenderer.on('intel:pilotStatsUpdated', listener);
      return () => ipcRenderer.removeListener('intel:pilotStatsUpdated', listener);
    },
    listManualStandings: () => ipcRenderer.invoke('intel:listManualStandings'),
    upsertManualStanding: (input) => ipcRenderer.invoke('intel:upsertManualStanding', input),
    deleteManualStanding: (id) => ipcRenderer.invoke('intel:deleteManualStanding', id)
  },
  structures: {
    list: (characterId) => ipcRenderer.invoke('structures:list', characterId),
    addManual: (input) => ipcRenderer.invoke('structures:addManual', input),
    deleteManual: (id) => ipcRenderer.invoke('structures:deleteManual', id)
  }
};

contextBridge.exposeInMainWorld('eveLens', bridgeApi);
