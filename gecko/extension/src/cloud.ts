/**
 * The Infomaniak services of Velo on Gecko: the same API clients as the Electron Velo (src/api), bound
 * to the token and the kDrive chosen in the settings. Mirrors src/main/services.ts and src/main/ai.ts
 * without Node: files go through the browser's downloads and file picker.
 */
import { listAiModels, listAiProducts, pickDefaultModel, streamChat } from '../../../src/api/ai';
import { InfomaniakApiError, InfomaniakClient } from '../../../src/api/client';
import * as calendar from '../../../src/api/calendar';
import { listContacts, type Contact } from '../../../src/api/contacts';
import * as drive from '../../../src/api/drive';
import * as mail from '../../../src/api/mail';
import { getProfile } from '../../../src/api/profile';
import { SYSTEM_PROMPT, quoted } from '../../../src/shared/ai-prompts';
import { tr } from '../../../src/shared/i18n';
import { matchesAll } from '../../../src/shared/search-match';
import type { AiEvent, AiMessage, AiStatus, CalendarEvent, DriveFile, Profile } from '../../../src/shared/types';
import { getSettings, getToken, onStoreChange, tokenStatus } from './store';

const PAGE_TEXT_LIMIT = 15_000;

let profileCache: Profile | null = null;
let driveIdCache: number | null = null;
let aiTarget: { productId: number; model: string } | null = null;
onStoreChange(() => {
  contactsCache = null;
  eventsCache = null;
  profileCache = null;
  driveIdCache = null;
  aiTarget = null;
});

export async function client(): Promise<InfomaniakClient> {
  const token = await getToken();
  if (!token) throw new InfomaniakApiError(tr('Nessun token API configurato. Aprilo dalle impostazioni.'), 401);
  return new InfomaniakClient(token);
}

export async function profile(): Promise<Profile> {
  profileCache ??= await getProfile(await client());
  return profileCache;
}

async function timezone(): Promise<string | null> {
  return profile().then((p) => p.timezone, () => null);
}

export async function driveId(): Promise<number> {
  const configured = (await getSettings()).driveId;
  if (configured) return configured;
  if (driveIdCache) return driveIdCache;
  const [first] = await drive.listDrives(await client());
  if (!first) throw new InfomaniakApiError(tr('Nessun kDrive trovato per questo account.'), 404);
  driveIdCache = first.id;
  return first.id;
}

export async function listDirectory(directoryId: number, cursor?: string | null) {
  const id = await driveId();
  return { ...(await drive.listDirectory(await client(), id, directoryId, cursor)), driveId: id };
}

export async function searchDrive(query: string): Promise<DriveFile[]> {
  return drive.searchFiles(await client(), await driveId(), query);
}

export async function driveWebUrl(file: Pick<DriveFile, 'id' | 'type' | 'parentId'>): Promise<string> {
  return drive.webUrl(await driveId(), file);
}

/** Downloads a kDrive file with the browser's downloads (it lands in the usual folder). */
export async function downloadFromDrive(fileId: number, name: string): Promise<string> {
  const res = await drive.downloadFile(await client(), await driveId(), fileId);
  const url = URL.createObjectURL(await res.blob());
  try {
    await browser.downloads.download({ url, filename: safeName(name) });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return name;
}

export async function uploadFiles(files: readonly File[], directoryId?: number): Promise<DriveFile[]> {
  const settings = await getSettings();
  const folder = directoryId ?? settings.driveUploadFolderId;
  const uploaded: DriveFile[] = [];
  for (const file of files) {
    if (file.size > drive.MAX_DIRECT_UPLOAD_BYTES) throw new InfomaniakApiError(tr('{0} supera 1 GB: caricalo dall\'app web di kDrive.', file.name), 413);
    uploaded.push(await drive.uploadFile(await client(), await driveId(), folder, safeName(file.name), new Uint8Array(await file.arrayBuffer())));
  }
  return uploaded;
}

export async function mailOverview() {
  return mail.getMailOverview(await client());
}

export async function sendMail(message: Parameters<typeof mail.sendMail>[1]): Promise<void> {
  return mail.sendMail(await client(), message);
}

export async function upcomingEvents(days = 7) {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const to = new Date(from.getTime() + days * 24 * 3600 * 1000);
  return calendar.upcomingEvents(await client(), from, to, await timezone());
}

export async function createEvent(event: Parameters<typeof calendar.createEvent>[1]): Promise<void> {
  await calendar.createEvent(await client(), event, await timezone());
}

// ---------- Unified search (as src/main/services.ts) ----------

const CACHE_MS = 5 * 60_000;
let contactsCache: { at: number; list: Contact[] } | null = null;
let eventsCache: { at: number; list: CalendarEvent[] } | null = null;

export async function searchMail(query: string) {
  return mail.searchMail(await client(), query);
}

export async function searchContacts(query: string): Promise<Contact[]> {
  if (!contactsCache || Date.now() - contactsCache.at > CACHE_MS) contactsCache = { at: Date.now(), list: await listContacts(await client()) };
  return contactsCache.list.filter((c) => matchesAll(query, c.name, ...c.emails)).slice(0, 8);
}

/** Events from a month ago to six months ahead whose title or place match; upcoming ones first. */
export async function searchEvents(query: string): Promise<CalendarEvent[]> {
  if (!eventsCache || Date.now() - eventsCache.at > CACHE_MS) {
    const from = new Date(Date.now() - 30 * 86_400_000);
    const to = new Date(Date.now() + 182 * 86_400_000);
    eventsCache = { at: Date.now(), list: await calendar.upcomingEvents(await client(), from, to, await timezone()) };
  }
  const now = Date.now();
  const hits = eventsCache.list.filter((e) => matchesAll(query, e.title, e.location));
  const upcoming = hits.filter((e) => Date.parse(e.end) >= now);
  const past = hits.filter((e) => Date.parse(e.end) < now).reverse();
  return [...upcoming, ...past].slice(0, 8);
}

// ---------- AI assistant ----------

export async function aiStatus(): Promise<AiStatus> {
  const s = await getSettings();
  return { enabled: s.aiEnabled, configured: (await tokenStatus()).configured, productId: s.aiProductId ?? aiTarget?.productId ?? null, model: s.aiModel };
}

async function target(): Promise<{ productId: number; model: string }> {
  const s = await getSettings();
  if (aiTarget && !s.aiProductId && !s.aiModel) return aiTarget;
  const c = await client();
  let productId = s.aiProductId;
  if (!productId) {
    const [product] = await listAiProducts(c);
    if (!product) throw new InfomaniakApiError(tr('Nessun prodotto AI Services trovato: attivalo nel Manager Infomaniak, poi riprova.'), 404);
    productId = product.id;
  }
  const model = s.aiModel ?? pickDefaultModel(await listAiModels(c));
  if (!model) throw new InfomaniakApiError(tr('Nessun modello IA disponibile.'), 404);
  aiTarget = { productId, model };
  return aiTarget;
}

/** Title, address and visible text of a tab (http, https or file), for the assistant. */
async function readTab(tabId: number): Promise<{ title: string; url: string; text: string } | null> {
  const tab = await browser.tabs.get(tabId);
  const url = tab.url ?? '';
  if (!/^(https?|file):/i.test(url)) return null;
  const [text] = await browser.tabs.executeScript(tabId, {
    code: `(document.body ? document.body.innerText : '').replace(/\\n{3,}/g, '\\n\\n').slice(0, ${PAGE_TEXT_LIMIT})`,
  });
  return { title: tab.title ?? '', url, text: String(text ?? '') };
}

const running = new Map<string, AbortController>();

/** Starts a chat and returns its id; the answer arrives in pieces through `send`. */
export function startChat(messages: AiMessage[], pageTabId: number | null, send: (event: AiEvent) => void): string {
  const id = crypto.randomUUID();
  const controller = new AbortController();
  running.set(id, controller);
  void (async () => {
    try {
      if (!(await getSettings()).aiEnabled) throw new InfomaniakApiError(tr('L’assistente IA è disattivato: attivalo in Impostazioni › Intelligenza artificiale.'), 400);
      const page = pageTabId != null ? await readTab(pageTabId).catch(() => null) : null;
      const system: AiMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }];
      if (page) system.push({ role: 'system', content: tr('L\'utente sta guardando la pagina «{0}» ({1}).\n{2}', page.title, page.url, quoted(tr('Contenuto della pagina'), page.text, PAGE_TEXT_LIMIT)) });
      const { productId, model } = await target();
      await streamChat(await client(), productId, model, [...system, ...messages.slice(-20)], (delta) => send({ id, delta }), controller.signal);
      send({ id, done: true });
    } catch (err) {
      if (controller.signal.aborted) send({ id, done: true });
      else send({ id, done: true, error: aiError(err) });
    } finally {
      running.delete(id);
    }
  })();
  return id;
}

export function cancelChat(id: string): void {
  running.get(id)?.abort();
}

function aiError(err: unknown): string {
  if (err instanceof InfomaniakApiError && err.status === 403) return tr('Il token API non può usare AI Services: crea un token che includa lo scope relativo all’IA (AI Services) e salvalo in Impostazioni › Account cloud.');
  return err instanceof Error ? err.message : String(err);
}

/** A file name without path separators or characters the systems refuse. */
function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').trim() || 'file';
}
