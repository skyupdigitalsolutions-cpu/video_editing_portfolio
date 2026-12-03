/**
 * Cloudinary -> website video list
 *
 * Reads every video inside your Cloudinary "portfolio" folder (and its
 * subfolders), uses each subfolder as a category, and writes site/videos.json,
 * which the website loads. No tags and no Cloudinary security changes needed.
 *
 * Run it after you upload, move or delete videos in Cloudinary:
 *   npm run update
 *
 * Your API secret stays on your computer; the website only gets the list.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const fs = require('fs');
const cloudinary = require('cloudinary').v2;

const {
  CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET,
  PORTFOLIO_FOLDER = 'portfolio',
} = process.env;

for (const [key, val] of Object.entries({ CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET })) {
  if (!val) {
    console.error(`Missing ${key} in sync/.env (copy env.example to .env and fill it in)`);
    process.exit(1);
  }
}

cloudinary.config({
  cloud_name: CLOUDINARY_CLOUD_NAME,
  api_key: CLOUDINARY_API_KEY,
  api_secret: CLOUDINARY_API_SECRET,
  secure: true,
});

const ROOT = PORTFOLIO_FOLDER.trim().replace(/^\/+|\/+$/g, '');
const OUT = path.resolve(__dirname, '../site/videos.json');

// The website plays exactly this version of each video. We ask Cloudinary to
// prepare it in advance so even large videos play straight away.
const WEB_RENDITION = { width: 1280, crop: 'limit', quality: 'auto', video_codec: 'auto', format: 'mp4' };
const hasWebRendition = (derived = []) =>
  derived.some((d) => /c_limit/.test(d.transformation) && /w_1280/.test(d.transformation) &&
    (d.format === 'mp4' || /\/mp4$/.test(d.transformation)));

// Folder name -> button label. "Cinamatic Edits" -> "Cinematic".
const SPELLING = { prodcast: 'Podcast', podcats: 'Podcast', cinamatic: 'Cinematic', cinematics: 'Cinematic', ai: 'AI' };
const categoryLabel = (folderName) => {
  const words = folderName
    .replace(/[_-]+/g, ' ')
    .replace(/\b(videos?|edits?|editing)\b/gi, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SPELLING[w.toLowerCase()] || w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  return words.join(' ') || folderName;
};

const fileTitle = (s) =>
  s.split('/').pop()
    .replace(/_[a-z0-9]{6}$/i, '')          // Cloudinary's random suffix, e.g. _x7k2pq
    .replace(/[_{]\s*\d+\s*mb\s*}?/i, '')   // "Video_{15mb}" -> "Video"
    .replace(/\(\d+\)$/, '')                 // "Ad Video (1)" -> "Ad Video"
    .replace(/[_-]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

function explain(err) {
  const e = err?.error || err;
  const code = e?.http_code;
  const msg = e?.message || String(err);
  if (code === 401) return `${msg}\nCheck CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in sync/.env.`;
  if (code === 403 || /forbidden|missing permissions/i.test(msg)) return `${msg}\nThis API key isn't allowed to read your media. In Cloudinary go to Settings > API Keys and use a key with full\n(admin) access, or give this key read permission. Then update CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in sync/.env.`;
  if (code === 420) return `${msg}\nCloudinary's hourly API limit was reached. Try again in an hour.`;
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN/.test(msg)) return `${msg}\nCheck your internet connection.`;
  return msg;
}

// Walk the portfolio folder and its subfolders and collect every video.
// Reads folders directly, so it doesn't depend on Cloudinary's search index.
async function subFolders(folder) {
  const out = [];
  let cursor;
  do {
    const res = await cloudinary.api.sub_folders(folder, { max_results: 500, next_cursor: cursor });
    out.push(...(res.folders || []).map((f) => f.path));
    cursor = res.next_cursor;
  } while (cursor);
  return out;
}

let fixedFolderMode = false;
async function videosInFolder(folder) {
  const out = [];
  let cursor;
  if (!fixedFolderMode) {
    try {
      do {
        const res = await cloudinary.api.resources_by_asset_folder(folder, { max_results: 500, context: true, tags: true, next_cursor: cursor });
        out.push(...(res.resources || []).filter((r) => r.resource_type === 'video').map((r) => ({ ...r, asset_folder: folder })));
        cursor = res.next_cursor;
      } while (cursor);
      return out;
    } catch (err) {
      // Older Cloudinary accounts use "fixed folders" and need a different call.
      const code = err?.error?.http_code;
      if (code !== 400 && code !== 404) throw err;
      fixedFolderMode = true;
      cursor = undefined;
    }
  }
  do {
    const res = await cloudinary.api.resources({
      resource_type: 'video', type: 'upload', prefix: `${folder}/`, max_results: 500, context: true, tags: true, next_cursor: cursor,
    });
    out.push(...(res.resources || [])
      .filter((r) => (r.folder ?? r.public_id.split('/').slice(0, -1).join('/')) === folder)
      .map((r) => ({ ...r, asset_folder: folder })));
    cursor = res.next_cursor;
  } while (cursor);
  return out;
}

async function walk(folder, found, report, children) {
  const vids = await videosInFolder(folder);
  report.push([folder, vids.length]);
  found.push(...vids);
  const subs = await subFolders(folder);
  children.set(folder, subs);
  for (const sub of subs) await walk(sub, found, report, children);
}

// For the "nothing found" message: where are the account's videos?
async function videoFoldersInAccount() {
  try {
    const res = await cloudinary.search.expression('resource_type:video').max_results(100).execute();
    const folders = (res.resources || []).map((r) => r.asset_folder ?? r.folder ?? '(home)');
    return { total: res.total_count ?? folders.length, folders: [...new Set(folders.map((f) => f || '(home)'))] };
  } catch { return null; }
}

function readPrevious() {
  try {
    const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    return new Map((prev.videos || []).map((v) => [`${v.public_id}@${v.version}`, v]));
  } catch { return new Map(); }
}

(async () => {
  console.log(`Reading videos in Cloudinary folder "${ROOT}" ...\n`);
  const videos = [];
  const report = [];
  const children = new Map();
  try {
    await walk(ROOT, videos, report, children);
  } catch (err) {
    if (err?.error?.http_code === 404) {
      console.log(`There is no folder called "${ROOT}" in Cloudinary (folder names are case-sensitive).`);
      console.log('Create it in the Media Library, or set PORTFOLIO_FOLDER in sync/.env to your folder name.');
      process.exit(1);
    }
    throw err;
  }

  for (const [folder, count] of report) console.log(`  ${String(count).padStart(3)} video(s)  ${folder}`);
  console.log('');

  if (videos.length === 0) {
    console.log(`No videos found in "${ROOT}" or its subfolders.`);
    const acct = await videoFoldersInAccount();
    if (acct && acct.total > 0) {
      console.log(`Your Cloudinary account has ${acct.total} video(s), in: ${acct.folders.slice(0, 15).join(', ')}`);
      console.log('Move them into the portfolio subfolders in the Media Library, then run this again.');
    } else if (acct) {
      console.log('Your Cloudinary account has no videos yet. Upload them into the portfolio subfolders,');
      console.log('wait until each upload finishes, then run "npm run update" again.');
    }
  }

  // Folders that only group other folders (like "portfolio/Video Portfolio")
  // are not categories themselves.
  const folderOf = (r) => r.asset_folder;

  // Find the folder whose subfolders are the categories. Wrapper folders with
  // a single subfolder and no videos of their own (like "Video Portfolio") are
  // skipped. Videos in deeper folders keep the category of the folder they sit
  // under, e.g. "Prodcast Video Edits/Batch 1/clip.mp4" -> Podcast.
  const direct = new Map(report);
  let categoryBase = ROOT;
  while ((children.get(categoryBase) || []).length === 1 && !direct.get(categoryBase)) {
    categoryBase = children.get(categoryBase)[0];
  }
  const categoryFolderOf = (folder) => {
    if (!folder.toLowerCase().startsWith(`${categoryBase.toLowerCase()}/`)) return null;
    return folder.slice(categoryBase.length + 1).split('/')[0];
  };

  const previous = readPrevious();
  const manifest = [];
  let preparing = 0;

  for (const r of videos) {
    const folder = folderOf(r);
    const catFolder = categoryFolderOf(folder);
    const category = catFolder ? categoryLabel(catFolder) : null;
    const ctx = r.context?.custom || r.context || {};
    const title = ctx.caption || ctx.title || fileTitle(r.display_name || r.public_id);

    let info = previous.get(`${r.public_id}@${r.version}`);
    if (!info || !info.ready) {
      try {
        const details = await cloudinary.api.resource(r.public_id, { resource_type: 'video', type: r.type || 'upload' });
        const ready = hasWebRendition(details.derived);
        if (!ready) {
          await cloudinary.uploader.explicit(r.public_id, {
            resource_type: 'video', type: r.type || 'upload', eager: [WEB_RENDITION], eager_async: true,
          });
        }
        info = { duration: details.duration, width: details.width, height: details.height, ready };
      } catch (err) {
        console.log(`! could not read details for ${r.public_id}: ${explain(err).split('\n')[0]}`);
        info = { duration: r.duration, width: r.width, height: r.height, ready: false };
      }
    }
    if (!info.ready) preparing++;

    manifest.push({
      public_id: r.public_id,
      version: r.version,
      title,
      category,
      duration: info.duration ? Math.round(info.duration * 10) / 10 : null,
      width: info.width || null,
      height: info.height || null,
      ready: Boolean(info.ready),
      // Cloudinary tags the website uses: "featured" (show first) and
      // "basic" / "standard" / "premium" / "animation" (badge)
      tags: (r.tags || []).map((t) => String(t).toLowerCase()),
    });
    const shownTags = (r.tags || []).filter((t) => /^(featured|basic|standard|premium|animation)$/i.test(t));
    console.log(`✓ ${category ? `[${category}] ` : ''}${title}${shownTags.length ? `  (${shownTags.join(', ')})` : ''}`);
  }

  const categories = [...new Set(manifest.map((v) => v.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  fs.writeFileSync(OUT, `${JSON.stringify({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    updated: new Date().toISOString(),
    categories,
    videos: manifest,
  }, null, 2)}\n`);

  console.log(`\nSaved ${manifest.length} video(s) in ${categories.length} categor${categories.length === 1 ? 'y' : 'ies'} to site/videos.json`);
  if (preparing) console.log(`${preparing} video(s) are still being prepared by Cloudinary. Run "npm run update" again in a few minutes.`);
  console.log('Reload the website to see the changes. Upload the site folder again if it is already online.');
})().catch((err) => {
  console.error(`\nUpdate stopped: ${explain(err)}`);
  process.exit(1);
});
