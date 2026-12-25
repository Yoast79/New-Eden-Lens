import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { BrowserWindow, Notification, app, clipboard, desktopCapturer, dialog, ipcMain, screen, shell } from 'electron';
import { errorLogger } from '../services/error-logger';
import { listRegularTxtFiles, readRegularFileCapped } from '../utils/safeLogFs';
import { FUZZWORK_DUMP_BASE } from '@shared/constants/eve';
import type { SdeImportProgress } from '@shared/types/esi';
import type { AppSettings, EsiRequestOptions } from '@shared/types/ipc';
import type { ModuleConfigRecord } from '@shared/types/module';
import { sanitizeDownloadUrl, sanitizeExternalUrl } from '@shared/utils/urlValidation';
import type { AppRepository } from '../db/repositories/appRepo';
import type { CharacterRepository } from '../db/repositories/characterRepo';
import type { SdeRepository } from '../db/repositories/sdeRepo';
import type { PkceAuthService } from '../services/auth-pkce';
import type { EsiClient } from '../services/esi-client';
import type { ParsedCosmicSignature, ParsedDScanEntry } from '@shared/types/clipboard';
import type { FittingSlotItem, KillWatchlistRow, RouteFindRequest, WhEdgeDto } from '@shared/types/modules-data';
import type { AnalyticsService } from '../services/analytics-service';
import type { AssetsService } from '../services/assets-service';
import type { BackgroundScheduler } from '../services/scheduler';
import type { SdeImporter } from '../services/sde-importer';
import type { FittingService } from '../services/fitting-service';
import type { FleetService } from '../services/fleet-service';
import type { IntelService } from '../services/intel-service';
import type { KillboardService } from '../services/killboard-service';
import type { MarketService } from '../services/market-service';
import type { NavigationService } from '../services/navigation-service';
import type { IntelTrackerService } from '../services/intel-tracker-service';
import type { HitDetectorService } from '../services/hit-detector-service';
import type { SkillPlannerService } from '../services/skill-planner-service';
import type { StructureService } from '../services/structure-service';
import type { MiningService } from '../services/mining-service';
import type { IndustryService } from '../services/industry-service';
import type { PlanetaryService } from '../services/planetary-service';
import type { MailService } from '../services/mail-service';
import type { CalendarService } from '../services/calendar-service';
import type { StandingsService } from '../services/standings-service';
import type { WormholeService } from '../services/wormhole-service';

export interface IpcDependencies {
  getMainWindow: () => BrowserWindow | null;
  getPopoutWindow: () => BrowserWindow | null;
  openPopoutWindow: () => void;
  setPopoutWindowOptions: (opts: { alwaysOnTop?: boolean; attachToEve?: boolean; opacity?: number }) => void;
  appRepo: AppRepository;
  characterRepo: CharacterRepository;
  sdeRepo: SdeRepository;
  authService: PkceAuthService;
  esiClient: EsiClient;
  sdeImporter: SdeImporter;
  scheduler: BackgroundScheduler;
  marketService: MarketService;
  skillPlannerService: SkillPlannerService;
  navigationService: NavigationService;
  intelService: IntelService;
  killboardService: KillboardService;
  fittingService: FittingService;
  analyticsService: AnalyticsService;
  wormholeService: WormholeService;
  intelTrackerService: IntelTrackerService;
  hitDetectorService: HitDetectorService;
  structureService: StructureService;
  fleetService: FleetService;
  assetsService: AssetsService;
  miningService: MiningService;
  industryService: IndustryService;
  planetaryService: PlanetaryService;
  mailService: MailService;
  calendarService: CalendarService;
  standingsService: StandingsService;
}

export function registerIpcHandlers(deps: IpcDependencies): void {
  const sendSdeProgress = (progress: SdeImportProgress) => {
    deps.getMainWindow()?.webContents.send('sde:import-progress', progress);
  };

  ipcMain.handle('app:getSettings', () => deps.appRepo.getSettings());
  ipcMain.handle('app:updateSettings', (_e, patch: Partial<AppSettings>) =>
    deps.appRepo.updateSettings(patch)
  );
  ipcMain.handle('app:getModuleConfigs', () => deps.appRepo.getModuleConfigs());
  ipcMain.handle('app:saveModuleConfigs', (_e, configs: ModuleConfigRecord[]) =>
    deps.appRepo.saveModuleConfigs(configs)
  );
  ipcMain.handle('app:notify', (_e, title: string, body: string) => {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  });
  ipcMain.handle('app:openExternal', (_e, url: string) => {
    const safeUrl = sanitizeExternalUrl(url);
    if (!safeUrl) {
      errorLogger.record('SECURITY', `Blocked unsafe external URL: ${String(url).slice(0, 120)}`);
      return;
    }
    return shell.openExternal(safeUrl);
  });
  ipcMain.handle('app:setFullScreen', (_e, enabled: boolean) => {
    const win = deps.getMainWindow();
    if (win) {
      if (enabled && win.isMaximized()) win.unmaximize();
      win.setFullScreen(enabled);
    }
    deps.appRepo.updateSettings({ fullScreen: enabled });
  });

  // XOR-obfuscated endpoint payloads (never exposed to renderer or plaintext binary strings)
  let lastFeedbackAt = 0;
  ipcMain.handle(
    'app:submitFeedback',
    async (
      _e,
      input: {
        kind: 'bug' | 'feature';
        title: string;
        message: string;
        contact?: string;
        includeLogs?: boolean;
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      const now = Date.now();
      if (now - lastFeedbackAt < 15_000) {
        return { ok: false, error: 'Please wait a few seconds before sending another report.' };
      }

      const clean = (val: string | undefined, max: number) =>
        (val ?? '')
          .replace(/@(everyone|here)/gi, '@\u200b$1')
          .trim()
          .slice(0, max);

      const title = clean(input.title, 120);
      const message = clean(input.message, 1800);
      const contact = clean(input.contact, 100);
      const versionStr = `v${app.getVersion()} (${process.platform})`;

      if (!title || !message) {
        return { ok: false, error: 'Summary and details are required.' };
      }

      const logText =
        input.kind === 'bug' && input.includeLogs
          ? errorLogger.getFormattedLog().replace(/@(everyone|here)/gi, '@\u200b$1')
          : undefined;

      try {
        const res = await fetch('https://www.new-eden-lens.com/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: input.kind,
            title,
            message,
            contact: contact || 'Anonymous',
            version: versionStr,
            logText
          })
        });
        if (!res.ok) {
          return { ok: false, error: 'Delivery service returned an error. Please try again later.' };
        }
        lastFeedbackAt = now;
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach feedback service. Check your connection.' };
      }
    }
  );

  ipcMain.handle('app:logError', (_e, source: string, message: string) => {
    errorLogger.record(String(source || 'RENDERER').slice(0, 40), String(message || '').slice(0, 2000));
  });

  ipcMain.handle('app:checkForUpdates', async () => {
    const currentVersion = app.getVersion();
    const parseSemver = (v: string): [number, number, number] => {
      const cleaned = v.replace(/^v/i, '').split('-')[0];
      const parts = cleaned.split('.').map((n) => parseInt(n, 10) || 0);
      return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
    };
    const isNewer = (latest: string, current: string): boolean => {
      const [la, lb, lc] = parseSemver(latest);
      const [ca, cb, cc] = parseSemver(current);
      if (la !== ca) return la > ca;
      if (lb !== cb) return lb > cb;
      return lc > cc;
    };

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch('https://new-eden-lens.com/api/releases', {
        signal: controller.signal
      });
      clearTimeout(timeout);
      if (!res.ok) return { updateAvailable: false, currentVersion, latestRelease: null };
      const data = (await res.json()) as {
        releases?: Array<{
          version: string;
          title: string;
          date: string;
          downloadUrl: string;
          fileSize?: string;
          notes: string;
        }>;
      };
      const latest = data.releases?.[0] ?? null;
      if (!latest || !latest.version) {
        return { updateAvailable: false, currentVersion, latestRelease: null };
      }
      return {
        updateAvailable: isNewer(latest.version, currentVersion),
        currentVersion,
        latestRelease: {
          ...latest,
          downloadUrl: sanitizeDownloadUrl(latest.downloadUrl)
        }
      };
    } catch {
      return { updateAvailable: false, currentVersion, latestRelease: null };
    }
  });
  ipcMain.handle('app:openPopout', () => {
    deps.openPopoutWindow();
  });
  ipcMain.handle('app:closePopout', () => {
    deps.getPopoutWindow()?.close();
  });
  ipcMain.handle('app:setPopoutOptions', (_e, opts: { alwaysOnTop?: boolean; attachToEve?: boolean; opacity?: number }) => {
    deps.setPopoutWindowOptions(opts);
  });

  ipcMain.handle('auth:listAccounts', () => deps.characterRepo.listAccounts());
  ipcMain.handle('auth:createAccount', (_e, label: string) =>
    deps.characterRepo.createAccount(label)
  );
  ipcMain.handle('auth:renameAccount', (_e, accountId: number, label: string) => {
    deps.characterRepo.renameAccount(accountId, label);
  });
  ipcMain.handle('auth:deleteAccount', (_e, accountId: number) => {
    deps.characterRepo.deleteAccount(accountId);
  });
  ipcMain.handle(
    'auth:assignCharacterAccount',
    (_e, characterId: number, accountId: number | null) => {
      deps.characterRepo.assignCharacterAccount(characterId, accountId);
    }
  );
  ipcMain.handle('auth:listCharacters', () => deps.characterRepo.listCharacters());
  ipcMain.handle('auth:loginPkce', async (_e, scopes?: string[], accountId?: number | null) => {
    const char = await deps.authService.login(scopes, accountId);
    void deps.scheduler.syncCharacterSnapshot(char.characterId);
    return char;
  });
  ipcMain.handle('auth:removeCharacter', (_e, characterId: number) => {
    deps.characterRepo.removeCharacter(characterId);
  });
  ipcMain.handle('auth:setDefaultCharacter', (_e, characterId: number) => {
    deps.characterRepo.setDefaultCharacter(characterId);
  });
  ipcMain.handle('auth:setMainCharacter', (_e, characterId: number) => {
    deps.characterRepo.setMainCharacter(characterId);
  });
  ipcMain.handle(
    'auth:updateCharacterMeta',
    (_e, characterId: number, patch: { description?: string; accentColor?: string }) => {
      deps.characterRepo.updateCharacterMeta(characterId, patch);
    }
  );
  ipcMain.handle('auth:refreshCharacter', async (_e, characterId: number) => {
    await deps.authService.refreshAccessToken(characterId);
    return deps.characterRepo.listCharacters().find((c) => c.characterId === characterId);
  });
  ipcMain.handle('auth:clearSsoSession', () => deps.authService.clearSsoSession());

  const esiWarnLastLogged = new Map<string, number>();
  ipcMain.handle('esi:request', async (_e, path: string, options?: EsiRequestOptions) => {
    try {
      const data = await deps.esiClient.request(path, options);
      return { __esiEnvelope: true, ok: true, data };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const warnKey = msg.replace(/\/(?=:)/g, '');
      const now = Date.now();
      const last = esiWarnLastLogged.get(warnKey) ?? 0;
      if (now - last > 30_000) {
        esiWarnLastLogged.set(warnKey, now);
        console.warn(`[ESI] ${msg}`);
      }
      return { __esiEnvelope: true, ok: false, error: msg };
    }
  });
  ipcMain.handle('esi:getStatus', () => deps.esiClient.getStatus());
  ipcMain.handle('esi:syncCharacterSnapshot', (_e, characterId: number) =>
    deps.scheduler.syncCharacterSnapshot(characterId)
  );

  ipcMain.handle('sde:getStatus', () => deps.sdeRepo.getStatus());
  ipcMain.handle('sde:importFuzzwork', async () => {
    try {
      const status = await deps.sdeImporter.importFromFuzzwork(sendSdeProgress);
      if (status.installed) {
        deps.fittingService.invalidateSdeCaches();
        deps.marketService.invalidateSdeCaches();
        deps.standingsService.invalidateCache();
      }
      return status;
    } catch (err) {
      sendSdeProgress({
        stage: 'error',
        progressPct: 0,
        message: err instanceof Error ? err.message : 'Fuzzwork SDE import failed'
      });
      throw err;
    }
  });
  ipcMain.handle('sde:checkUpdate', async () => {
    try {
      const res = await fetch(`${FUZZWORK_DUMP_BASE}/invTypes.csv`, { method: 'HEAD' });
      if (!res.ok) return { available: false, remoteTag: null };
      const remoteTag = res.headers.get('last-modified') || res.headers.get('etag') || null;
      return { available: Boolean(remoteTag), remoteTag };
    } catch {
      return { available: false, remoteTag: null };
    }
  });
  ipcMain.handle('sde:importLocalSqlite', async () => {
    const win = deps.getMainWindow();
    const picker = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Select Fuzzwork EVE SDE SQLite File',
      properties: ['openFile'],
      filters: [{ name: 'SQLite Database', extensions: ['sqlite', 'db'] }]
    });
    if (picker.canceled || picker.filePaths.length === 0) {
      return deps.sdeRepo.getStatus();
    }
    try {
      const status = await deps.sdeImporter.importFromLocalSqlite(picker.filePaths[0], sendSdeProgress);
      if (status.installed) {
        deps.fittingService.invalidateSdeCaches();
        deps.marketService.invalidateSdeCaches();
        deps.standingsService.invalidateCache();
      }
      return status;
    } catch (err) {
      sendSdeProgress({
        stage: 'error',
        progressPct: 0,
        message: err instanceof Error ? err.message : 'Local SQLite SDE import failed'
      });
      throw err;
    }
  });
  ipcMain.handle('sde:searchTypes', (_e, query: string, limit?: number) =>
    deps.sdeRepo.searchTypes(query, limit)
  );
  ipcMain.handle('sde:getStationsByCorps', (_e, corpIds: number[]) =>
    deps.sdeRepo.getStationsByCorps(corpIds)
  );
  ipcMain.handle('sde:getJumpsFromSystem', (_e, originSystemId: number, targetSystemIds: number[]) =>
    deps.sdeRepo.getJumpsFromSystem(originSystemId, targetSystemIds)
  );
  ipcMain.handle('sde:lookupTypesByNames', (_e, names: string[]) =>
    deps.sdeRepo.lookupTypesByNames(names)
  );
  ipcMain.handle('sde:searchSystems', (_e, query: string, limit?: number) =>
    deps.sdeRepo.searchSystems(query, limit)
  );

  ipcMain.handle('clipboard:readText', () => clipboard.readText());
  ipcMain.handle('clipboard:writeText', (_e, text: string) => {
    clipboard.writeText(text);
  });

  ipcMain.handle('db:getCharacterWalletHistory', (_e, characterId: number | null) =>
    deps.characterRepo.getWalletHistory(characterId)
  );
  ipcMain.handle('db:getCharacterSkills', (_e, characterId: number) =>
    deps.characterRepo.getCharacterSkills(characterId)
  );

  ipcMain.handle('market:getQuotesForTypes', (_e, regionId: number, typeIds: number[]) =>
    deps.marketService.getQuotesForTypes(regionId, typeIds)
  );
  ipcMain.handle('market:getHistory', (_e, regionId: number, typeId: number) =>
    deps.marketService.getMarketHistory(regionId, typeId)
  );
  ipcMain.handle('market:listInvestments', (_e, characterId: number | null) =>
    deps.marketService.listInvestments(characterId)
  );
  ipcMain.handle('market:addInvestment', (_e, input) => {
    deps.marketService.addInvestment(input);
  });
  ipcMain.handle('market:markInvestmentSold', (_e, id: number, soldPrice: number) => {
    deps.marketService.markInvestmentSold(id, soldPrice);
  });
  ipcMain.handle('market:deleteInvestment', (_e, id: number) => {
    deps.marketService.deleteInvestment(id);
  });
  ipcMain.handle('market:getLpOffers', (_e, corporationId: number, regionId: number) =>
    deps.marketService.getLpOffers(corporationId, regionId)
  );
  ipcMain.handle('market:buildLpIndex', () => deps.marketService.buildLpStoreIndex());
  ipcMain.handle('market:findStoresForType', (_e, typeId: number, regionId: number) =>
    deps.marketService.findStoresForType(typeId, regionId)
  );
  ipcMain.handle('market:searchLpItems', (_e, query: string, limit?: number) =>
    deps.marketService.searchLpItems(query, limit)
  );
  ipcMain.handle('market:getCharacterLp', (_e, characterId: number) =>
    deps.marketService.getCharacterLp(characterId)
  );
  ipcMain.handle('market:listNpcCorporations', () => deps.marketService.listNpcCorporations());
  ipcMain.handle('market:getCharacterOrders', (_e, characterId: number | null, forceRefresh?: boolean) =>
    deps.marketService.getCharacterOrders(characterId, forceRefresh)
  );
  ipcMain.handle('market:getCharacterContracts', (_e, characterId: number | null, forceRefresh?: boolean) =>
    deps.marketService.getCharacterContracts(characterId, forceRefresh)
  );
  ipcMain.handle(
    'market:getContractDetails',
    (_e, characterId: number, contractId: number, contractType: string) =>
      deps.marketService.getContractDetails(characterId, contractId, contractType)
  );

  ipcMain.handle('killboard:startStream', () => {
    deps.killboardService.start(deps.getMainWindow);
  });
  ipcMain.handle('killboard:stopStream', () => {
    deps.killboardService.stop();
  });
  ipcMain.handle('killboard:isRunning', () => deps.killboardService.isRunning());
  ipcMain.handle('killboard:getRecent', (_e, limit?: number, search?: string, groupId?: number | null) =>
    deps.killboardService.getRecentKillmails(limit, search, groupId ?? null)
  );
  ipcMain.handle('killboard:listGroups', () => deps.killboardService.listGroups());
  ipcMain.handle('killboard:saveGroup', (_e, input) => deps.killboardService.saveGroup(input));
  ipcMain.handle('killboard:deleteGroup', (_e, id: number) => deps.killboardService.deleteGroup(id));
  ipcMain.handle('killboard:setPopoutGroup', (_e, id: number | null, active?: boolean) =>
    deps.killboardService.setPopoutGroup(id, active)
  );
  ipcMain.handle(
    'killboard:resolveEntityNames',
    (_e, kind: 'character' | 'corporation' | 'alliance', query: string) =>
      deps.killboardService.resolveEntityNames(kind, query)
  );
  ipcMain.handle(
    'killboard:lookupEntity',
    (
      _e,
      kind: 'character' | 'corporation' | 'alliance' | 'ship_type' | 'solar_system',
      entityId: number,
      mode: 'all' | 'kills' | 'losses',
      page?: number,
      pageSize?: number
    ) => deps.killboardService.lookupEntity(kind, entityId, mode, page, pageSize)
  );
  ipcMain.handle('killboard:listWatchlists', () => deps.killboardService.listWatchlists());
  ipcMain.handle('killboard:addWatchlist', (_e, input: Omit<KillWatchlistRow, 'id'>) =>
    deps.killboardService.addWatchlist(input)
  );
  ipcMain.handle('killboard:removeWatchlist', (_e, id: number) =>
    deps.killboardService.removeWatchlist(id)
  );

  ipcMain.handle(
    'fitting:simulate',
    (
      _e,
      shipTypeId: number,
      items: FittingSlotItem[],
      characterId: number | null,
      options?: { skillOverrideLevel?: number | null; implantTypeIds?: number[]; priceRegionId?: number }
    ) => deps.fittingService.simulateFit(shipTypeId, items, characterId, options)
  );
  ipcMain.handle(
    'fitting:browseModules',
    (
      _e,
      tab: 'all' | 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'drone' | 'charge',
      query: string,
      shipTypeId?: number,
      hullRestricted?: boolean,
      fittedTypeIds?: number[]
    ) => deps.fittingService.browseModules(tab, query, shipTypeId, hullRestricted, fittedTypeIds)
  );
  ipcMain.handle('fitting:parseEft', (_e, rawText: string) => deps.fittingService.parseEft(rawText));
  ipcMain.handle('fitting:list', (_e, characterId: number | null, scope?: 'all' | 'character' | 'corporation' | 'alliance') =>
    deps.fittingService.listFittings(characterId, scope)
  );
  ipcMain.handle('fitting:save', (_e, input) => deps.fittingService.saveFitting(input));
  ipcMain.handle(
    'fitting:delete',
    (_e, id: number, characterId: number | null, scope?: 'all' | 'character' | 'corporation' | 'alliance') =>
      deps.fittingService.deleteFitting(id, characterId, scope)
  );
  ipcMain.handle('fitting:getPilotClones', (_e, characterId: number, forceRefresh?: boolean) =>
    deps.fittingService.getPilotClones(characterId, forceRefresh)
  );
  ipcMain.handle('fitting:resolveImplants', (_e, typeIds: number[]) =>
    deps.fittingService.resolveImplants(typeIds)
  );
  ipcMain.handle('fitting:syncFromEsi', (_e, characterId: number) =>
    deps.fittingService.syncFromEsi(characterId)
  );
  ipcMain.handle('fitting:pushToEsi', (_e, characterId: number, fit) =>
    deps.fittingService.pushToEsi(characterId, fit)
  );

  ipcMain.handle('fleets:list', () => deps.fleetService.listFleets());
  ipcMain.handle('fleets:create', (_e, name: string, description: string) =>
    deps.fleetService.createFleet(name, description)
  );
  ipcMain.handle('fleets:delete', (_e, id: number) => deps.fleetService.deleteFleet(id));
  ipcMain.handle('fleets:addMember', (_e, input) => deps.fleetService.addMember(input));
  ipcMain.handle('fleets:removeMember', (_e, memberId: number) =>
    deps.fleetService.removeMember(memberId)
  );
  ipcMain.handle('fleets:update', (_e, id: number, name: string, description: string) =>
    deps.fleetService.updateFleet(id, name, description)
  );
  ipcMain.handle('fleets:duplicate', (_e, id: number) =>
    deps.fleetService.duplicateFleet(id)
  );
  ipcMain.handle(
    'fleets:updateMember',
    (_e, memberId: number, input: { roleLabel: string; quantity: number; notes: string; fitName?: string }) =>
      deps.fleetService.updateMember(memberId, input)
  );

  ipcMain.handle('assets:list', (_e, characterId: number | null, includeCorp?: boolean) =>
    deps.assetsService.listAssets(characterId, includeCorp)
  );
  ipcMain.handle('assets:sync', (_e, characterId: number | null, includeCorp?: boolean) =>
    deps.assetsService.syncAssets(characterId, includeCorp)
  );
  ipcMain.handle('assets:syncCorp', (_e, corporationId?: number | null) =>
    deps.assetsService.syncCorpAssets(corporationId ?? null)
  );

  ipcMain.handle('analytics:getPilotAnalytics', (_e, characterId: number | null) =>
    deps.analyticsService.syncAndGetAnalytics(characterId)
  );
  ipcMain.handle('analytics:getWalletJournal', (_e, characterId: number | null) =>
    deps.analyticsService.getWalletJournal(characterId)
  );
  ipcMain.handle('analytics:getOrgSummaries', () =>
    deps.analyticsService.getOrgSummaries()
  );
  ipcMain.handle('analytics:getCorpAllianceDetail', (_e, characterId: number | null) =>
    deps.analyticsService.getCorpAllianceDetail(characterId)
  );
  ipcMain.handle('analytics:getAllCorporations', () =>
    deps.analyticsService.getAllCorporations()
  );
  ipcMain.handle('analytics:listAccessibleCorpWallets', () =>
    deps.analyticsService.listAccessibleCorpWallets()
  );
  ipcMain.handle(
    'analytics:getCorpWalletJournal',
    (_e, corporationId: number, characterId: number, division: number) =>
      deps.analyticsService.getCorpWalletDivisionJournal(corporationId, characterId, division)
  );
  ipcMain.handle('mail:getMailbox', (_e, characterId: number | null, forceRefresh?: boolean) =>
    deps.mailService.getMailbox(characterId, Boolean(forceRefresh))
  );
  ipcMain.handle('mail:getUnreadCount', (_e, characterId: number | null) =>
    deps.mailService.getUnreadCount(characterId)
  );
  ipcMain.handle('mail:readMail', (_e, characterId: number, mailId: number) =>
    deps.mailService.readMail(characterId, mailId)
  );
  ipcMain.handle('mail:setReadStatus', (_e, characterId: number, mailId: number, read: boolean) =>
    deps.mailService.setReadStatus(characterId, mailId, read)
  );
  ipcMain.handle('mail:markAllRead', (_e, characterId: number | null) =>
    deps.mailService.markAllRead(characterId)
  );
  ipcMain.handle('mail:deleteMail', (_e, characterId: number, mailId: number) =>
    deps.mailService.deleteMail(characterId, mailId)
  );
  ipcMain.handle(
    'mail:deleteMails',
    (_e, items: Array<{ characterId: number; mailId: number }>) =>
      deps.mailService.deleteMails(items)
  );
  ipcMain.handle(
    'mail:sendMail',
    (
      _e,
      characterId: number,
      input: {
        recipientQuery: string;
        recipientType: 'character' | 'corporation' | 'alliance' | 'mailing_list';
        subject: string;
        body: string;
      }
    ) => deps.mailService.sendMail(characterId, input)
  );
  ipcMain.handle('calendar:getCalendar', (_e, characterId: number | null, forceRefresh?: boolean) =>
    deps.calendarService.getCalendar(characterId, Boolean(forceRefresh))
  );
  ipcMain.handle(
    'calendar:addAppEvent',
    (
      _e,
      input: {
        characterId: number | null;
        title: string;
        eventDate: string;
        durationMinutes: number;
        creatorKind: 'self' | 'corp' | 'alliance';
        creatorName: string;
        notes: string;
      }
    ) => deps.calendarService.addAppEvent(input)
  );
  ipcMain.handle('calendar:deleteAppEvent', (_e, appEventId: number) =>
    deps.calendarService.deleteAppEvent(appEventId)
  );
  ipcMain.handle('standings:getOverview', (_e, forceRefresh?: boolean) =>
    deps.standingsService.getOverview(Boolean(forceRefresh))
  );
  ipcMain.handle(
    'standings:writeStanding',
    (
      _e,
      input: {
        writeToGame: boolean;
        characterId: number | null;
        targetName: string;
        targetId?: number | null;
        standing: number;
        sourceLabel?: string;
        notes?: string;
      }
    ) => deps.standingsService.writeStanding(input)
  );
  ipcMain.handle(
    'standings:deleteGameContact',
    (_e, characterId: number, targetId: number) =>
      deps.standingsService.deleteGameContact(characterId, targetId)
  );
  ipcMain.handle('standings:saveNote', (_e, targetId: number, notes: string) =>
    deps.standingsService.saveNote(targetId, notes)
  );

  ipcMain.handle('wh:listMaps', () => deps.wormholeService.listMaps());
  ipcMain.handle('wh:getMapState', (_e, mapId: number) => deps.wormholeService.getMapState(mapId));
  ipcMain.handle(
    'wh:addNode',
    (_e, mapId: number, solarSystemId: number, posX?: number, posY?: number) => {
      deps.wormholeService.addNode(mapId, solarSystemId, posX, posY);
    }
  );
  ipcMain.handle(
    'wh:updateNodePosition',
    (_e, mapId: number, solarSystemId: number, posX: number, posY: number) => {
      deps.wormholeService.updateNodePosition(mapId, solarSystemId, posX, posY);
    }
  );
  ipcMain.handle(
    'wh:updateEdgeStatus',
    (
      _e,
      edgeId: number,
      patch: { whType?: string; massStatus?: WhEdgeDto['massStatus']; timeStatus?: WhEdgeDto['timeStatus'] }
    ) => {
      deps.wormholeService.updateEdgeStatus(edgeId, patch);
    }
  );
  ipcMain.handle(
    'wh:saveSignatures',
    (_e, mapId: number, solarSystemId: number, entries: ParsedCosmicSignature[]) => {
      deps.wormholeService.saveSignatures(mapId, solarSystemId, entries);
    }
  );
  ipcMain.handle('wh:pollLocations', (_e, mapId: number, characterId?: number | null) =>
    deps.wormholeService.pollLocationsAndTrack(mapId, characterId ?? null)
  );
  ipcMain.handle('wh:clearMap', (_e, mapId: number) => {
    deps.wormholeService.clearMap(mapId);
  });
  ipcMain.handle('wh:fetchTheraTurnur', (_e, originSystemId?: number | null) =>
    deps.wormholeService.fetchTheraTurnur(originSystemId ?? null)
  );

  ipcMain.handle('intelTracker:start', () => {
    deps.intelTrackerService.start(deps.getMainWindow);
  });
  ipcMain.handle('intelTracker:stop', () => {
    deps.intelTrackerService.stop();
  });
  ipcMain.handle('hitDetector:start', (_e, dir?: string) => deps.hitDetectorService.start(dir));
  ipcMain.handle('hitDetector:stop', () => deps.hitDetectorService.stop());
  ipcMain.handle('hitDetector:getStatus', () => deps.hitDetectorService.getStatus());
  ipcMain.handle('hitDetector:focusClient', (_e, characterName: string) => {
    if (dwmAddon?.focusClient && dwmAddon.focusClient(characterName)) {
      return true;
    }
    return deps.hitDetectorService.focusEveClient(characterName);
  });
  type DwmAddon = {
    registerThumbnail: (hwnd: Buffer, characterName: string) => { id: number; width: number; height: number } | null;
    updateThumbnail: (
      id: number,
      dest: { left: number; top: number; right: number; bottom: number },
      src?: { left: number; top: number; right: number; bottom: number }
    ) => boolean;
    unregisterThumbnail: (id: number) => void;
    focusClient?: (characterName: string) => boolean;
  };
  const attachedMoveListeners = new WeakSet<BrowserWindow>();
  const movingSenderIds = new Set<number>();
  let dwmAddon: DwmAddon | null = null;
  try {
    const req = createRequire(import.meta.url);
    const candidates = [
      path.join(process.resourcesPath, 'native', 'dwm-thumbnail', 'build', 'Release', 'dwm_thumbnail.node'),
      path.join(app.getAppPath(), 'native', 'dwm-thumbnail', 'build', 'Release', 'dwm_thumbnail.node')
    ];
    if (!app.isPackaged) {
      candidates.push(
        path.join(process.cwd(), 'native', 'dwm-thumbnail', 'build', 'Release', 'dwm_thumbnail.node')
      );
    }
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        dwmAddon = req(p) as DwmAddon;
        break;
      }
    }
  } catch {
    dwmAddon = null;
  }
  const dwmThumbs = new Map<number, Map<string, { id: number; width: number; height: number; charName: string }>>();
  const clearDwmForSender = (senderId: number) => {
    const map = dwmThumbs.get(senderId);
    if (!map || !dwmAddon) return;
    for (const entry of map.values()) {
      dwmAddon.unregisterThumbnail(entry.id);
    }
    map.clear();
  };
  ipcMain.handle(
    'hitDetector:dwmSync',
    (
      e,
      slots: Array<{
        key: string;
        characterName: string;
        rect: { left: number; top: number; right: number; bottom: number };
        crop?: { x: number; y: number; w: number; h: number };
      }>
    ) => {
      if (!dwmAddon || !Array.isArray(slots)) return false;
      const safeSlots = slots.slice(0, 32);
      const win = BrowserWindow.fromWebContents(e.sender);
      if (!win || win.isDestroyed()) return false;
      const senderId = e.sender.id;
      if (!attachedMoveListeners.has(win)) {
        attachedMoveListeners.add(win);
        win.on('will-move', () => movingSenderIds.add(senderId));
        win.on('moved', () => movingSenderIds.delete(senderId));
      }
      if (movingSenderIds.has(senderId)) return true;
      let map = dwmThumbs.get(senderId);
      if (!map) {
        map = new Map();
        dwmThumbs.set(senderId, map);
        win.once('closed', () => {
          clearDwmForSender(senderId);
          dwmThumbs.delete(senderId);
        });
      }
      const wanted = new Set(safeSlots.map((s) => s.key));
      for (const [k, entry] of map.entries()) {
        if (!wanted.has(k)) {
          dwmAddon.unregisterThumbnail(entry.id);
          map.delete(k);
        }
      }
      const hwnd = win.getNativeWindowHandle();
      const dpr = screen.getDisplayMatching(win.getBounds()).scaleFactor || 1;
      for (const s of safeSlots) {
        if (
          !s?.rect ||
          !Number.isFinite(s.rect.left) ||
          !Number.isFinite(s.rect.top) ||
          !Number.isFinite(s.rect.right) ||
          !Number.isFinite(s.rect.bottom)
        ) {
          continue;
        }
        let entry = map.get(s.key);
        if (entry && entry.charName !== s.characterName) {
          dwmAddon.unregisterThumbnail(entry.id);
          map.delete(s.key);
          entry = undefined;
        }
        if (!entry) {
          const reg = dwmAddon.registerThumbnail(hwnd, s.characterName);
          if (!reg) continue;
          entry = { ...reg, charName: s.characterName };
          map.set(s.key, entry);
        }
        const pad = Math.round(2 * dpr);
        const dest = {
          left: Math.round(s.rect.left * dpr) + pad,
          top: Math.round(s.rect.top * dpr) + pad,
          right: Math.round(s.rect.right * dpr) - pad,
          bottom: Math.round(s.rect.bottom * dpr) - pad
        };
        const src =
          s.crop && entry.width > 0 && entry.height > 0
            ? {
                left: Math.max(0, Math.round((s.crop.x / 100) * entry.width)),
                top: Math.max(0, Math.round((s.crop.y / 100) * entry.height)),
                right: Math.min(entry.width, Math.round(((s.crop.x + s.crop.w) / 100) * entry.width)),
                bottom: Math.min(entry.height, Math.round(((s.crop.y + s.crop.h) / 100) * entry.height))
              }
            : undefined;
        const srcW = src ? Math.max(1, src.right - src.left) : entry.width;
        const srcH = src ? Math.max(1, src.bottom - src.top) : entry.height;
        const destW = Math.max(1, dest.right - dest.left);
        const destH = Math.max(1, dest.bottom - dest.top);
        if (srcW > 0 && srcH > 0) {
          const scale = Math.min(destW / srcW, destH / srcH);
          const fitW = Math.max(1, Math.round(srcW * scale));
          const fitH = Math.max(1, Math.round(srcH * scale));
          const offX = Math.floor((destW - fitW) / 2);
          const offY = Math.floor((destH - fitH) / 2);
          dest.left += offX;
          dest.top += offY;
          dest.right = dest.left + fitW;
          dest.bottom = dest.top + fitH;
        }
        dwmAddon.updateThumbnail(entry.id, dest, src);
      }
      return true;
    }
  );
  ipcMain.handle('hitDetector:dwmClear', (e) => {
    clearDwmForSender(e.sender.id);
  });
  let cachedSourceIds: { at: number; list: { id: string; name: string }[] } | null = null;
  ipcMain.handle('hitDetector:getSourceId', async (_e, characterName: string) => {
    try {
      const now = Date.now();
      if (!cachedSourceIds || now - cachedSourceIds.at > 2000) {
        const list = await desktopCapturer.getSources({
          types: ['window'],
          thumbnailSize: { width: 1, height: 1 }
        });
        cachedSourceIds = { at: now, list: list.map((s) => ({ id: s.id, name: s.name })) };
      }
      const lower = characterName.toLowerCase();
      const match =
        cachedSourceIds.list.find((s) => s.name.toLowerCase() === `eve - ${lower}`) ??
        cachedSourceIds.list.find(
          (s) => s.name.toLowerCase().startsWith('eve - ') && s.name.toLowerCase().includes(lower)
        );
      return match?.id ?? null;
    } catch {
      return null;
    }
  });
  let cachedSources: { at: number; list: Electron.DesktopCapturerSource[] } | null = null;
  ipcMain.handle(
    'hitDetector:captureClient',
    async (
      _e,
      characterName: string,
      crop?: { x: number; y: number; w: number; h: number }
    ) => {
      try {
        const now = Date.now();
        if (!cachedSources || now - cachedSources.at > 350) {
          const list = await desktopCapturer.getSources({
            types: ['window'],
            thumbnailSize: { width: 2560, height: 1080 }
          });
          cachedSources = { at: now, list };
        }
        const lower = characterName.toLowerCase();
        const match =
          cachedSources.list.find((s) => s.name.toLowerCase() === `eve - ${lower}`) ??
          cachedSources.list.find(
            (s) => s.name.toLowerCase().startsWith('eve - ') && s.name.toLowerCase().includes(lower)
          );
        if (!match) return null;
        let img = match.thumbnail;
        if (crop) {
          const size = img.getSize();
          if (size.width > 0 && size.height > 0) {
            const x = Math.max(0, Math.min(size.width - 1, Math.round((crop.x / 100) * size.width)));
            const y = Math.max(0, Math.min(size.height - 1, Math.round((crop.y / 100) * size.height)));
            const width = Math.max(10, Math.min(size.width - x, Math.round((crop.w / 100) * size.width)));
            const height = Math.max(10, Math.min(size.height - y, Math.round((crop.h / 100) * size.height)));
            img = img.crop({ x, y, width, height });
          }
        }
        return `data:image/jpeg;base64,${img.toJPEG(65).toString('base64')}`;
      } catch {
        return null;
      }
    }
  );
  ipcMain.handle('intelTracker:isRunning', () => deps.intelTrackerService.isRunning());
  ipcMain.handle('intelTracker:getLogDir', () => deps.intelTrackerService.getDefaultLogDir());
  ipcMain.handle(
    'intelTracker:readGamelogStats',
    async (
      _e,
      folder: string,
      sinceMs: number
    ): Promise<{ maxDealt: number; maxTaken: number; kills: number; bountyIsk: number }> => {
      let maxDealt = 0;
      let maxTaken = 0;
      let kills = 0;
      let bountyIsk = 0;
      try {
        if (!folder) return { maxDealt, maxTaken, kills, bountyIsk };
        const files = listRegularTxtFiles(folder)
          .filter((f) => f.mtimeMs >= sinceMs - 60_000)
          .sort((a, b) => b.mtimeMs - a.mtimeMs)
          .slice(0, 5);
        for (const file of files) {
          const content = readRegularFileCapped(file.full);
          if (!content) continue;
          const lines = content.split(/\r?\n/);
          for (const line of lines) {
            if (!line.includes('(combat)') && !line.includes('(bounty)')) continue;
            const tsMatch = line.match(/^\[\s*(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\s*\]/);
            if (tsMatch) {
              const lineMs = Date.UTC(
                Number(tsMatch[1]),
                Number(tsMatch[2]) - 1,
                Number(tsMatch[3]),
                Number(tsMatch[4]),
                Number(tsMatch[5]),
                Number(tsMatch[6])
              );
              if (lineMs < sinceMs) continue;
            }
            const clean = line.replace(/<[^>]+>/g, '');
            const toMatch = clean.match(/(\d+)\s+to\s+/i);
            if (toMatch) {
              const dmg = parseInt(toMatch[1], 10);
              if (dmg > maxDealt) maxDealt = dmg;
            }
            const fromMatch = clean.match(/(\d+)\s+from\s+/i);
            if (fromMatch) {
              const dmg = parseInt(fromMatch[1], 10);
              if (dmg > maxTaken) maxTaken = dmg;
            }
            if (line.includes('(bounty)')) {
              const iskMatch = clean.match(/([\d.,]+)\s*ISK/i);
              if (iskMatch) {
                const raw = iskMatch[1].replace(/[.,]\d{2}$/, '').replace(/[.,]/g, '');
                const amt = parseInt(raw, 10);
                if (Number.isFinite(amt)) bountyIsk += amt;
              }
            }
            if (line.includes('(bounty)') || /destroys/i.test(clean)) {
              kills += 1;
            }
          }
        }
      } catch {
        // ignore read errors
      }
      return { maxDealt, maxTaken, kills, bountyIsk };
    }
  );

  ipcMain.handle('intelTracker:selectLogDir', async () => {
    const win = deps.getMainWindow();
    const picker = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Select EVE Chatlogs Folder',
      properties: ['openDirectory']
    });
    if (picker.canceled || picker.filePaths.length === 0) return null;
    const chosen = picker.filePaths[0];
    deps.appRepo.updateSettings({ intelTrackerLogDir: chosen });
    return chosen;
  });
  ipcMain.handle('intelTracker:setNotifyEnabled', (_e, enabled: boolean) => {
    deps.intelTrackerService.setNotifyEnabled(enabled);
  });
  ipcMain.handle('intelTracker:setMaxJumps', (_e, jumps: number) => {
    deps.intelTrackerService.setMaxJumps(jumps);
  });
  ipcMain.handle('intelTracker:listChannels', () => deps.intelTrackerService.listAvailableChannels());
  ipcMain.handle('intelTracker:setChannels', (_e, channels: string[]) => {
    deps.intelTrackerService.setChannels(channels);
  });
  ipcMain.handle('intelTracker:setWatches', (_e, watches: string[]) => {
    deps.intelTrackerService.setWatches(watches);
  });
  ipcMain.handle(
    'intelTracker:setSetups',
    (_e, setups: import('@shared/types/modules-data').IntelTrackerSetupDto[]) => {
      deps.intelTrackerService.setSetups(setups);
    }
  );
  ipcMain.handle('intelTracker:setActiveSystemId', (_e, systemId: number | null) => {
    deps.intelTrackerService.setActiveSystemId(systemId);
  });
  ipcMain.handle('intelTracker:setCharacterSystemId', (_e, characterId: number, systemId: number | null) => {
    deps.intelTrackerService.setCharacterSystemId(characterId, systemId);
  });
  ipcMain.handle('intelTracker:getRecentEvents', () => deps.intelTrackerService.getRecentEvents());
  ipcMain.handle('intelTracker:clearEvents', () => {
    deps.intelTrackerService.clearEvents();
  });
  ipcMain.handle('intelTracker:dismissEvent', (_e, id: string) => {
    deps.intelTrackerService.dismissEvent(id);
  });

  ipcMain.handle(
    'skills:resolveRequirements',
    (_e, targets: Array<{ typeId: number; targetLevel?: number }>, characterId: number | null) =>
      deps.skillPlannerService.resolveSkillRequirements(targets, characterId)
  );
  ipcMain.handle('skills:syncAttributesAndImplants', (_e, characterId: number) =>
    deps.skillPlannerService.syncCharacterAttributesAndImplants(characterId)
  );
  ipcMain.handle('mining:syncLedger', (_e, characterId: number, regionId: number) =>
    deps.miningService.syncLedger(characterId, regionId)
  );
  ipcMain.handle('mining:getLiveStatus', () => deps.miningService.getLiveStatus());
  ipcMain.handle('mining:startLogWatcher', (_e, customDir?: string, regionId?: number) =>
    deps.miningService.startLogWatcher(customDir, regionId)
  );
  ipcMain.handle('mining:stopLogWatcher', () => deps.miningService.stopLogWatcher());
  ipcMain.handle('mining:clearLive', () => deps.miningService.clearLiveLog());
  ipcMain.handle('mining:pickLogDir', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Select EVE Gamelogs Folder',
      properties: ['openDirectory']
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });
  ipcMain.handle('industry:searchBlueprints', (_e, query: string, limit?: number) =>
    deps.industryService.searchBlueprints(query, limit)
  );
  ipcMain.handle(
    'industry:calculate',
    (_e, req: import('@shared/types/modules-data').IndustryCalculationRequest) =>
      deps.industryService.calculate(req)
  );
  ipcMain.handle('industry:getSystemCostIndex', (_e, solarSystemId: number) =>
    deps.industryService.getSystemCostIndex(solarSystemId)
  );
  ipcMain.handle(
    'industry:listOwnedBlueprints',
    (
      _e,
      characterId: number | null,
      includeCorp?: boolean,
      options?: { corporationId?: number | null; corpOnly?: boolean }
    ) => deps.industryService.listOwnedBlueprints(characterId, includeCorp, options)
  );
  ipcMain.handle(
    'industry:listCharacterJobs',
    (
      _e,
      characterId: number | null,
      includeCorp?: boolean,
      options?: { corporationId?: number | null; corpOnly?: boolean }
    ) => deps.industryService.listCharacterJobs(characterId, includeCorp, options)
  );
  ipcMain.handle(
    'planetary:getOverview',
    (_e, characterId: number | null, regionId: number, pocoTaxPct: number) =>
      deps.planetaryService.getOverview(characterId, regionId, pocoTaxPct)
  );
  ipcMain.handle('skills:getSkillMonitor', (_e, characterId: number) =>
    deps.skillPlannerService.getSkillMonitor(characterId)
  );

  ipcMain.handle('nav:listRegions', () => deps.navigationService.listRegions());
  ipcMain.handle('nav:getFleetLocations', (_e, characterId: number) =>
    deps.navigationService.getFleetLocations(characterId)
  );
  ipcMain.handle('nav:getSystemStations', (_e, solarSystemId: number, characterId?: number | null) =>
    deps.navigationService.getSystemStations(solarSystemId, characterId ?? null)
  );
  ipcMain.handle('nav:scanRegionStations', (_e, regionId: number, characterId?: number | null) =>
    deps.navigationService.scanRegionStations(regionId, characterId ?? null)
  );
  ipcMain.handle('nav:scanStationsWithinJumps', (_e, originSystemId: number, maxJumps: number) =>
    deps.navigationService.scanStationsWithinJumps(originSystemId, maxJumps)
  );
  ipcMain.handle('nav:getMapData', (_e, regionId: number | null) =>
    deps.navigationService.getMapData(regionId)
  );
  ipcMain.handle('nav:syncSystemActivity', () => deps.navigationService.syncSystemActivity());
  ipcMain.handle(
    'nav:saveSystemNote',
    (
      _e,
      input: {
        solarSystemId: number;
        hasIceBelt: boolean;
        timerLabel?: string | null;
        timerExpiresAt?: number | null;
        note?: string | null;
      }
    ) => {
      deps.navigationService.saveSystemNote(input);
    }
  );
  ipcMain.handle(
    'nav:setAutopilotWaypoint',
    (
      _e,
      characterId: number,
      destinationId: number,
      clearOtherWaypoints: boolean,
      addToBeginning?: boolean
    ) =>
      deps.navigationService.setAutopilotWaypoint(
        characterId,
        destinationId,
        clearOtherWaypoints,
        addToBeginning
      )
  );
  ipcMain.handle('nav:findRoute', (_e, req: RouteFindRequest) =>
    deps.navigationService.findRoute(req)
  );
  ipcMain.handle(
    'nav:calculateRouteEta',
    (
      _e,
      req: {
        systemIds: number[];
        alignTimeSec: number;
        warpSpeedAuPerSec: number;
        autopilot: boolean;
      }
    ) => deps.navigationService.calculateRouteEta(req)
  );
  ipcMain.handle(
    'nav:findCynoSystems',
    (_e, req: { originSystemId: number; maxRangeLy: number }) =>
      deps.navigationService.findCynoSystems(req)
  );
  ipcMain.handle(
    'nav:findCynoRoute',
    (_e, req: { originSystemId: number; destinationSystemId: number; maxRangeLy: number }) =>
      deps.navigationService.findCynoRoute(req)
  );
  ipcMain.handle(
    'nav:resolveRouteShareCode',
    (
      _e,
      input: {
        shareCode?: string;
        systemNames?: string[];
        entries?: Array<{ name: string; isWaypoint: boolean; waypointIndex?: number }>;
      }
    ) => deps.navigationService.resolveRouteShareCode(input)
  );
  ipcMain.handle('nav:listJumpGates', () => deps.navigationService.listJumpGates());
  ipcMain.handle('nav:importJumpGatesText', (_e, rawText: string) =>
    deps.navigationService.importJumpGatesText(rawText)
  );
  ipcMain.handle('nav:deleteJumpGate', (_e, id: number) =>
    deps.navigationService.deleteJumpGate(id)
  );
  ipcMain.handle('nav:listSavedRoutes', () => deps.navigationService.listSavedRoutes());
  ipcMain.handle('nav:saveRoute', (_e, input) => deps.navigationService.saveRoute(input));
  ipcMain.handle('nav:renameRoute', (_e, id: number, name: string, description: string) =>
    deps.navigationService.renameRoute(id, name, description)
  );
  ipcMain.handle('nav:deleteRoute', (_e, id: number) => deps.navigationService.deleteRoute(id));

  ipcMain.handle('intel:analyzeDScan', (_e, entries: ParsedDScanEntry[]) =>
    deps.intelService.analyzeDScan(entries)
  );
  deps.intelService.setOnPilotStatsUpdated((payload) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('intel:pilotStatsUpdated', payload);
      }
    }
  });
  ipcMain.handle(
    'intel:analyzeLocalPilots',
    (_e, pilotNames: string[], activeCharacterId?: number | null) =>
      deps.intelService.analyzeLocalPilots(pilotNames, activeCharacterId ?? null)
  );
  ipcMain.handle('intel:listManualStandings', () => deps.intelService.listManualStandings());
  ipcMain.handle('intel:upsertManualStanding', (_e, input) =>
    deps.intelService.upsertManualStanding(input)
  );
  ipcMain.handle('intel:deleteManualStanding', (_e, id: number) => {
    const res = deps.intelService.deleteManualStanding(id);
    deps.standingsService.removeManualStandingFromCache(id);
    return res;
  });

  ipcMain.handle('structures:list', (_e, characterId: number | null) =>
    deps.structureService.listStructures(characterId)
  );
  ipcMain.handle('structures:addManual', (_e, input) => {
    deps.structureService.addManualStructure(input);
  });
  ipcMain.handle('structures:deleteManual', (_e, id: number) => {
    deps.structureService.deleteManualStructure(id);
  });
}
