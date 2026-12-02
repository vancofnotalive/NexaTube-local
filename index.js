


let internalTrace = {
  activePage: "HOME",
  homeFeedVideos: [],
  shortPlaylist: [],
  downloads: [],
  knownContents: [],
  
}
const _ImpNotificationMessageData = {
  "type": "IMP-MESSAGE",
  messageText: null,
  duration: 0,
  state: false,
  success: true
}
let layouts = {
phone: "phone",
desk: "desktop"
}
const isApp = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

/**
 *  * @property {"VIDEO"|"SHORT"} type
 *  * @property {string} channelImage   channel profile picture URL, or "" if not available
 * @typedef {Object} YoutubeVideo
 * @property {string} id
 * @property {string} url
 * @property {string} title
 * @property {string} channel
 * @property {string} thumbnail
 * @property {string} duration
 * @property {string} views
 * @property {string} likes
 */

/**
 * @typedef {Object} SearchResult
 * @property {boolean} ok            true when the search worked
 * @property {"extension"|"phone"} source   which way was used
 * @property {YoutubeVideo[]} videos  up to 5 videos (empty array on failure)
 * @property {string} [error]        only present when ok is false
 */

const Preference = {
  downloads: {
    GetAll: () => {
      let data = localStorage.getItem("setting-downloads");
      if (data)
        data = JSON.parse(data);
      else 
        data = [];

      return data;
    },
    Set: (guid , title , location , status , url) => {
     let data = localStorage.getItem("setting-downloads");
      if (data)
        data = JSON.parse(data);
      else 
        data = [];

let existing = data.find(d => d.id == guid);
if (existing) {
  existing.title = title
  existing.location = location
  existing.status = status
  existing.url = url
  data = data.filter(d => d.id != existing.id);
  data.push(existing);
  localStorage.setItem("setting-downloads" , JSON.stringify(data))
  return;
}
      data.push({
        id: guid,
        title: title,
        location: location,
        status: status,
        url: url
      })

      localStorage.setItem("setting-downloads" , JSON.stringify(data))
      return;
    },
    GetById: (id) => {
     let data = localStorage.getItem("setting-downloads");
      if (data)
        data = JSON.parse(data);
      else 
        data = [];
return data.find(d => d.id == id);
    },
    RemoveById: (id) => {
 let data = localStorage.getItem("setting-downloads");
      if (data) {

        data = JSON.parse(data);
        data = data.filter(d => d.id != id);
      }
      else 
        data = [];

      localStorage.setItem("setting-downloads" , JSON.stringify(data))

    },
    RemoveAllDownloads: () => {
      localStorage.setItem("setting-downloads" , JSON.stringify([]))

    },
    preferedLocation: null,
    _DownloadStaus: {
      downloading: "DOWNLOADING",
      critical: "CRITICAL",
      complete: "COMPLETED",
      fail: "FAILED"
    }

  }
}


// =====================================================================
// PUBLIC API: this is the only thing the rest of your code needs
// =====================================================================
let Youtube_API = {
  /**
   * Search YouTube. Never throws, always returns an object.
   * @param {string} searchValue
   * @param {boolean} [byExtension]  true = extension, false = phone app
   * @param {{maxResults?: number, withLikes?: boolean}} [options]
   * @returns {Promise<SearchResult>}
   */
  GetSearchResults: (searchValue, byExtension = !isApp, options = {}) =>
    API_SearchVideoFromYoutube(searchValue, byExtension, { ...options, mode: "search" }),

  /**
   * Get the logged-out YouTube home page videos. Never throws.
   * @param {boolean} [byExtension]
   * @param {{maxResults?: number, withLikes?: boolean}} [options]
   * @returns {Promise<SearchResult>}
   */
  GetHomePageVideos: (byExtension = !isApp, options = {}) =>
    API_SearchVideoFromYoutube("", byExtension, { ...options, mode: "home" })
};

// =====================================================================
// EVERYTHING for fetching videos lives inside this one function
// =====================================================================
async function API_SearchVideoFromYoutube(searchValue, byExtension, options = {}) {
  // ---------- settings (change these here) ----------
  const MAX_SHORTS = options.maxShorts || 0;   // 0 = no shorts
  const MODE = options.mode || "search";
  const MAX_RESULTS = options.maxResults || 5;
  const WITH_LIKES = options.withLikes !== false;
  const FETCH_OPTIONS = {
    credentials: "include",
    headers: {
      "Accept-Language": "en-US,en;q=0.9",
      "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
      "Cookie": "SOCS=CAI; CONSENT=YES+cb"
    }
  };
  const VIDEO_KEYS = ["videoRenderer", "compactVideoRenderer", "videoWithContextRenderer"];

  // ---------- way 1: through the browser extension (desktop) ----------
  function searchByExtension(query) {
    return new Promise((resolve, reject) => {
      if (document.documentElement.getAttribute("data-nexa-ext") !== "true") {
        return reject(new Error("Nexatube extension is not installed (or the tab needs a refresh)."));
      }
      let extId = localStorage.getItem("nexaExtId");
      if (!extId) {
        extId = prompt("Paste your Nexatube extension ID:");
        if (!extId) return reject(new Error("Extension ID is required."));
        extId = extId.trim();
        localStorage.setItem("nexaExtId", extId);
      }
      chrome.runtime.sendMessage(extId, {
        type: MODE === "home" ? "HOME" : "SEARCH",
        query,
        maxResults: MAX_RESULTS,
        withLikes: WITH_LIKES
      }, (response) => {
        if (chrome.runtime.lastError) {
          localStorage.removeItem("nexaExtId");
          return reject(new Error("Extension error: " + chrome.runtime.lastError.message + " (saved ID cleared, try again)"));
        }
        if (!response) return reject(new Error("No response from extension."));
        if (!response.ok) return reject(new Error(response.error));
        resolve(response.videos);
      });
    });
  }

  // ---------- way 2: directly from the phone app ----------
  function isLiveVideo(v) {
  // 1) badge on the video: "LIVE NOW"
  const badges = v.badges || [];
  if (badges.some(b => b.metadataBadgeRenderer?.style === "BADGE_STYLE_TYPE_LIVE_NOW")) return true;

  // 2) the overlay on the thumbnail (where the duration normally sits)
  const overlays = v.thumbnailOverlays || [];
  if (overlays.some(o => o.thumbnailOverlayTimeStatusRenderer?.style === "LIVE")) return true;

  // 3) fallback for layouts with a different structure
  return /BADGE_STYLE_TYPE_LIVE_NOW|"style":"LIVE"/.test(JSON.stringify(v));
}
  async function searchByPhone(query) {
    const url = MODE === "home"
      ? "https://www.youtube.com/"
      : "https://www.youtube.com/results?search_query=" + encodeURIComponent(query);
    const res = await fetch(url, FETCH_OPTIONS);
    if (!res.ok) throw new Error("YouTube returned status " + res.status);
    const html = await res.text();

    const data = extractInitialData(html);
    if (!data) {
      const i = html.indexOf("ytInitialData");
      throw new Error(
        "No results data. length=" + html.length +
        ", occurrences=" + (html.split("ytInitialData").length - 1) +
        ", around=" + html.slice(Math.max(0, i - 30), i + 80).replace(/\s+/g, " ")
      );
    }
    const entries = [];
    collectContent(data, entries);
    if (entries.length === 0) {
      const counts = {};
      collectRendererNames(data, counts);
      throw new Error("No video renderers. found=" + JSON.stringify(counts).slice(0, 1500));
    }

    const seenIds = new Set();
    const unique = entries.filter((e) => {
      const id = e.kind === "short" ? getShortId(e.data) : e.data.videoId;
      if (!id || seenIds.has(id)) return false;
      seenIds.add(id);
      e.id = id;
      return true;
    });

    const longEntries = unique.filter((e) => e.kind === "video").slice(0, MAX_RESULTS);
    const shortEntries = unique.filter((e) => e.kind === "short").slice(0, MAX_SHORTS);

    if (MAX_SHORTS > 0 && shortEntries.length === 0) {
      const counts = {};
      collectRendererNames(data, counts);
      console.warn("No shorts found. Renderer names:", JSON.stringify(counts).slice(0, 1500));
    }

    const videos = interleave(longEntries, shortEntries, 3).map(toContent);

    if (WITH_LIKES) {
      await Promise.all(
        videos.filter((v) => v.type === "VIDEO").map(async (video) => {
          try { video.likes = await getLikes(video.id); }
          catch (e) { video.likes = "N/A"; }
        })
      );
    }
    return videos;
  }

  async function getLikes(videoId) {
    const res = await fetch("https://www.youtube.com/watch?v=" + videoId, FETCH_OPTIONS);
    if (!res.ok) return "N/A";
    const html = await res.text();
    const patterns = [
      /"likeCountIfLiked":\{"content":"([^"]+)"/,
      /"likeCountIfIndifferent":\{"content":"([^"]+)"/,
      /"expandedLikeCountIfIndifferent":\{"content":"([^"]+)"/,
      /like this video along with ([\d,\.]+) other people/,
      /"likeCount":"(\d+)"/
    ];
    for (const p of patterns) {
      const m = html.match(p);
      if (m) return m[1];
    }
    return "N/A";
  }

  // ---------- parsing helpers ----------
  function decodeJsString(s) {
    const map = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" };
    return s.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([\s\S]))/g, (m, x, u, c) => {
      if (x) return String.fromCharCode(parseInt(x, 16));
      if (u) return String.fromCharCode(parseInt(u, 16));
      return c in map ? map[c] : c;
    });
  }

  function extractInitialData(html) {
    let idx = 0;
    while ((idx = html.indexOf("ytInitialData", idx)) !== -1) {
      idx += "ytInitialData".length;
      const head = html.slice(idx, idx + 30);

      // Format 1: ytInitialData = '\x7b\x22...'  (quoted string with escapes)
      const q = head.match(/^["'\]]*\s*=\s*(['"])/);
      if (q) {
        const quote = q[1];
        const start = idx + q[0].length;
        let p = start;
        while (p < html.length && html[p] !== quote) {
          if (html[p] === "\\") p++;
          p++;
        }
        try { return JSON.parse(decodeJsString(html.slice(start, p))); }
        catch (e) { continue; }
      }

      // Format 2: ytInitialData = { ... }  (plain object)
      const m = head.match(/^["'\]]*\s*=\s*\{/);
      if (m) {
        const start = idx + m[0].length - 1;
        let depth = 0, inStr = false, esc = false;
        for (let p = start; p < html.length; p++) {
          const c = html[p];
          if (inStr) {
            if (esc) esc = false;
            else if (c === "\\") esc = true;
            else if (c === '"') inStr = false;
          } else if (c === '"') inStr = true;
          else if (c === "{") depth++;
          else if (c === "}") {
            depth--;
            if (depth === 0) {
              try { return JSON.parse(html.slice(start, p + 1)); }
              catch (e) { break; }
            }
          }
        }
      }
    }
    return null;
  }

  function collectContent(node, out) {
  if (!node || typeof node !== "object") return;
  for (const k of VIDEO_KEYS) {
    const v = node[k];
    if (v && v.videoId) out.push({ kind: isShortRenderer(v) ? "short" : "video", data: v });
  }
  if (node.reelItemRenderer && node.reelItemRenderer.videoId) out.push({ kind: "short", data: node.reelItemRenderer });
  if (node.shortsLockupViewModel) out.push({ kind: "short", data: node.shortsLockupViewModel });
  for (const key in node) collectContent(node[key], out);
}
function isShortRenderer(v) {
  const url = v.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || "";
  if (url.startsWith("/shorts/")) return true;
  return (v.thumbnailOverlays || []).some((o) => o.thumbnailOverlayTimeStatusRenderer?.style === "SHORTS");
}
function getShortId(s) {
  if (s.videoId) return s.videoId;
  const tap = s.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId;
  if (tap) return tap;
  const m = String(s.entityId || "").match(/shorts-shelf-item-([\w-]{11})/);
  if (m) return m[1];
  const any = JSON.stringify(s).match(/"videoId":"([\w-]{11})"/);
  return any ? any[1] : null;
}
function interleave(videos, shorts, every) {
  const out = [];
  let s = 0;
  videos.forEach((v, i) => {
    out.push(v);
    if ((i + 1) % every === 0 && s < shorts.length) out.push(shorts[s++]);
  });
  while (s < shorts.length) out.push(shorts[s++]);
  return out;
}
function toContent(e) {
  const s = e.data;
  if (e.kind === "short") {
    const thumbs = s.thumbnail?.thumbnails || s.thumbnail?.sources || [];
    let thumb = thumbs.length ? thumbs[thumbs.length - 1].url : "";
    if (thumb.startsWith("//")) thumb = "https:" + thumb;
    return {
      type: "SHORT",
      id: e.id,
      url: "https://www.youtube.com/shorts/" + e.id,
      title: txt(s.headline) || txt(s.title) || s.overlayMetadata?.primaryText?.content || "(no title)",
      channel: txt(s.ownerText) || txt(s.shortBylineText) || "",
      channelImage: getChannelImage(s),
      thumbnail: thumb || "https://i.ytimg.com/vi/" + e.id + "/hqdefault.jpg",
      duration: "N/A",
      isLive: false,
      views: txt(s.viewCountText) || txt(s.shortViewCountText) || s.overlayMetadata?.secondaryText?.content || "N/A",
      likes: "N/A"
    };
  }
  return {
    type: "VIDEO",
    id: s.videoId,
    url: "https://www.youtube.com/watch?v=" + s.videoId,
    title: txt(s.title) || txt(s.headline) || "(no title)",
    channel: txt(s.ownerText) || txt(s.shortBylineText) || "",
    channelImage: getChannelImage(s),
    thumbnail: "https://i.ytimg.com/vi/" + s.videoId + "/hqdefault.jpg",
    duration: isLiveVideo(s) ? "LIVE" : (txt(s.lengthText) || "N/A"),
    isLive: isLiveVideo(s),
    views: txt(s.viewCountText) || txt(s.shortViewCountText) || "N/A",
    likes: "N/A"
  };
}

  function txt(x) {
    if (!x) return "";
    return x.simpleText || (x.runs ? x.runs.map((r) => r.text).join("") : "");
  }
  function getChannelImage(v) {
  const sets = [
    v.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails, // desktop layout
    v.channelThumbnail?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails,                   // some mobile layouts
    v.channelThumbnail?.thumbnails                                                                  // other mobile layouts
  ];
  for (const list of sets) {
    if (Array.isArray(list) && list.length > 0) {
      let url = list[list.length - 1].url || "";   // last = largest
      if (url.startsWith("//")) url = "https:" + url;
      if (url) return url;
    }
  }
  return "";
}

  function collectRendererNames(node, counts) {
    if (!node || typeof node !== "object") return;
    for (const key in node) {
      if (/Renderer$|ViewModel$/.test(key)) counts[key] = (counts[key] || 0) + 1;
      collectRendererNames(node[key], counts);
    }
  }

  // ---------- main flow (never throws) ----------
  const source = byExtension ? "extension" : "phone";
  try {
    const query = String(searchValue || "").trim();
    if (MODE === "search" && !query) throw new Error("Search value is empty.");

    const videos = byExtension
      ? await searchByExtension(query)
      : await searchByPhone(query);

    return { ok: true, source, videos };
  } catch (err) {
    return { ok: false, source, error: (err && err.message) ? err.message : String(err), videos: [] };
  }
}

// =====================================================================
// NAVIGATION / STATUS BAR COLOR (phone app only, does nothing in a desktop browser)
// =====================================================================
function getBarColor() {
  const C = window.Capacitor;
  if (!C) return null;
  if (C.Plugins && C.Plugins.BarColor) return C.Plugins.BarColor;
  if (C.registerPlugin) return C.registerPlugin("BarColor");
  return null;
}
async function setBarColor(hex, darkIcons = false, options = {}) {
  document.documentElement.style.setProperty("--navigation-bg" , hex)
  const plugin = getBarColor();
  if (!plugin) return;
  if (!window.Capacitor.isNativePlatform || !window.Capacitor.isNativePlatform()) return;
  try {
    await plugin.setColor({
      color: hex,
      darkIcons: darkIcons,
      color2: options.color2,
      start: options.start,      // space on the left, 0 to 1
      width: options.width,      // width of the second colour, 0 to 1
      statusColor: options.statusColor ?? "#00040c",
      statusDarkIcons: options.statusDarkIcons ?? false
    });
    document.querySelector(".phone-layout").setAttribute("--bottom-bar-color" , hex)
  } catch (e) {
    console.warn("Bar color failed:", e);
  }
}
function getCurrentActiveDeviceElement() {

let layouts = document.querySelectorAll(".___layout");
let layout = Array.from(layouts).find(l => getComputedStyle(l).display == "flex"  || 
getComputedStyle(l).display == "contents" 
|| getComputedStyle(l).display == "block" )

return layout;
}
function isPhone() {
  let activeDevice = getCurrentActiveDeviceElement();
  return activeDevice.getAttribute("data-layout") == "phone"
    
   
}

function SetSettingsPage() {

  setPage("SETTINGS")
 // do something specifc to each phone and desktop if needed to
}
document.addEventListener("click" , async (e) => {
  let target = e.target;
  
  function isElement(className) {
   return e.target.classList.contains(className) || e.target.closest("." + className);
  }
  function getElement(className) {
    let element = e.target.classList.contains(className) ? e.target : e.target.closest("." + className);
    return element
  }

  
  if (isElement("_app-page-btn")) {
    
    let  button = getElement("_app-page-btn")
    let pageName = button.getAttribute("data-page-name");
    
    let isFromPhone = isPhone();
    if (isFromPhone) {
let button = getElement("_app-page-btn");
if (!button.classList.contains("_app-page-btn--active")) {

  document.querySelectorAll("._app-page-btn")
  .forEach(btn => {
    if (btn.getAttribute("data-page-name") == pageName) {
      if (!btn.classList.contains("_app-page-btn--active")) {
      btn.classList.add("_app-page-btn--active")
      }
      

    }
    else {
      
      btn.classList.remove("_app-page-btn--active") 
      btn.style.removeProperty("align-items");
    }
  })



   if (pageName == "HOME") {
    
    setPage("HOME")
  }
   else  if (pageName == "SETTINGS")  {
    UI_SetPhonePageBtnActive(false , false , true);
    setPage("SETTINGS")
    setTimeout(() => {

    }, 1000)
  }
  else if (pageName == "MUSIC") {
    
    UI_SetPhonePageBtnActive(true , false , false);
    setPage("MUSIC")
  }
}
else {
  // do something if a button already is opened
  if (pageName == "HOME") {

    if (internalTrace.activePage == "HOME") {

      document.querySelectorAll("._phone-home-content-container")
      .forEach(container => {
        
        container.scrollTop = 0;
      })
    }
    else if (internalTrace.activePage == "HOME_SEARCH_RESULT") {
      document.querySelectorAll("._phone-search-yt-feed")
      .forEach(container => {
        
        container.scrollTop = 0;
      })
    }
    
  }
 
}

}
  }
  else if (isElement("_watch-video-trigger")) {
    let trigger = getElement("_watch-video-trigger")
    let video = trigger.closest("._home-feed-video");
    let url = trigger.getAttribute("data-url");

    let videoTitle = video.querySelector("._title").textContent;
    let channelImg = video.querySelector("._channel-img").getAttribute("data-channel-url");
    
let channelName = video.querySelector("._channel-name").textContent;
let likes = video.querySelector("._likes-value").textContent;
let views = video.querySelector("._views-value").textContent;
 Player.play(url , 0)
 loadDescription(url);

   setVideoWatchPage(true , {
    url: url,
    title: videoTitle,
    views: views,
    likes: likes,
    channelImage: channelImg,
    channelName: channelName


   })

Nexatube_Store.AddWatched(internalTrace.homeFeedVideos.find(v => v.url == url))


  }
  else if (isElement("_watch-desc-trigger")) {
    let desc = target.closest("._watch-desc");
    if (!desc.classList.contains("_watch-desc--open")) {
      desc.classList.add("_watch-desc--open")
    }
    else {
      desc.classList.remove("_watch-desc--open")
    }
  }
  else if (isElement("_watch-comments-trigger")) {
    let desc = target.closest("._watch-comments");
    if (!desc.classList.contains("_watch-comments--open")) {
      desc.classList.add("_watch-comments--open")
    }
    else {
      desc.classList.remove("_watch-comments--open")
    }
  }
  else if (isElement("_string-viewer")) {
    let viewerElement = getElement("_string-viewer");
    let modalTitle = viewerElement.hasAttribute("data-title") ?
     viewerElement.getAttribute("data-title") : null;
     let modalValue = viewerElement.hasAttribute("data-value") ? 
     viewerElement.getAttribute("data-value") : viewerElement.textContent;

MODAL_UI__stringViewer(true , modalTitle , modalValue)
  }
  else if (target.classList.contains("_string-viewer-modal")) {
    MODAL_UI__stringViewer(false)
  }
  else if (isElement("_string-viewer-copy-value")) {
    let modal = target.closest("._string-viewer-modal")
    let valueToCopy = modal.querySelector("._value").textContent;

  }
  else if (isElement("_short-watch-trigger")) {
    let short = target.closest("._home-feed-short");
  if (short.closest(".home-feed")) {
  let url = short.getAttribute("data-url");
    
    let shortsFromHomeFeed = internalTrace.homeFeedVideos.filter(c => c.type == "SHORT")
   let shortData = internalTrace.homeFeedVideos.find(c => c.url == url && c.type == "SHORT");
   let indexOfShort = shortsFromHomeFeed.indexOf(shortData);
  shortsFromHomeFeed = shortsFromHomeFeed.slice(indexOfShort)
  internalTrace.shortPlaylist = shortsFromHomeFeed;
    playShortFeed();
    Nexatube_Store.AddWatched(shortData)
  }
}
else if (isElement("_home-search-input")) {
  if (target.closest(".phone-layout") && !target.closest("._yt-search-result--active")) {

    phoneSearchUiTrigger(true)
  }
}
else if (isElement("_home-search-input-search-btn")) {
  let input = getCurrentActiveDeviceElement().querySelector("._home-search-input");
 let searchType = input.getAttribute("data-search");
 
 if (searchType == "URL") {
   let url = input.value.trim();
   setSearchStatusOfPhoneSearch(true)
   
   let isUrl = isYouTubeUrl(url)
   if (isUrl) {

  let result = await playVideoFromSearchBar(url)
  if (!result) {
    setSearchStatusOfPhoneSearch(false , false , true)
    alert("Failed to find the video or short")
    return;
  }
  NexaSearchValueHistory.add(url , true);
  setSearchStatusOfPhoneSearch(false , false , true)
  return;
}
else {
  
  setSearchStatusOfPhoneSearch(false , false , false , false , true)
  
  
}
}
else if (searchType == "VIDEOS")   {
 let searchValue = input.value.trim(); 
 // search by video
 setSearchStatusOfPhoneSearch(true)
   const r = await NexaSearch(searchValue, searchType);
  if (!r.ok) { alert(r.error); return; }
 await renderSearchResultFeed(r , "VIDEOS")
 setTimeout(() => {
   if (r.videos.length > 0) {
     
     setSearchStatusOfPhoneSearch(false , false , false , true)
     NexaSearchValueHistory.add(searchValue , false);
    }
    else {
      
      setSearchStatusOfPhoneSearch(false , true , false , false)
    }
  }, 600);

  
}
else if (searchType == "SHORTS") {
  
  let searchValue = input.value.trim(); 
// search by shorts
 setSearchStatusOfPhoneSearch(true)
   const r = await NexaSearch(searchValue, searchType);
  if (!r.ok) { alert(r.error); return; }
 await renderSearchResultFeed(r , "SHORTS")
 setTimeout(() => {
  if (r.videos.length > 0) {

    setSearchStatusOfPhoneSearch(false , false , false , true)
    NexaSearchValueHistory.add(searchValue , false);
  }
  else {
    
    setSearchStatusOfPhoneSearch(false , true , false , false)
  }
 }, 600);

 
}





}
else if (isElement("_search-result")) {
let btn = getElement("_search-result");
let valueToSearchFor = btn.querySelector("._search-result-value").textContent;

}
else if (isElement("_short-page-more-details")) {
UI_PhoneShortMoreDetailMenu(true)
}
else if (isElement("_nexa-action-btn")) {
  let btn = getElement("_nexa-action-btn");
  let task = btn.getAttribute("data-task");
  if (task == "DOWNLOAD_WATCH_VIDEO") {
    let url = btn.closest("._page").getAttribute("data-content-url");
if (!url) {
  alert("Failed to identify video please close the app and reopen the video and then click download")
}
    requestDownload(url);

  }
  else if (task == "DOWNLOAD_SHORT") {
    let url = btn.closest("._page").querySelector("._short--visible").getAttribute("data-url");
    alert(url)
    if (!url) {

      alert("Could not identfie the short to download")
      return;
    }
    requestDownload(url)
  }
  else if (task == "SAVE_SHORT") {
    alert("Feature is in progress")
  }
  else if (task == "EXCLUDE_SHORT_FROM_HISTORY") {
    alert("Feature is in progress")

  }
}
else if (target.classList.contains("_short-more-details-closer")) {
 UI_PhoneShortMoreDetailMenu(false)
}
else if (isElement("_sub-setting-page-close")) {
  SetSettingSubPage(null , true);
}
else if (isElement("_sub-setting-page-link")) {
  let btn = getElement("_sub-setting-page-link");
  let pageName = btn.getAttribute("data-setting-page-name");
  
  SetSettingSubPage(pageName);
}
else if (isElement("_download-cancel")) {
  let guid = target.closest("._download-content-file").getAttribute("data-guid");
  let job = getJobByGuid(guid);
  cancelDownload(job.id)

}
else if (isElement("_retry-download")) {
let url = target.closest("._download-content-file").getAttribute("data-content-url");
  requestDownload(url)
}
else if (isElement("_change-download-content-location")) {
  let downloadPath = await chooseDownloadFolder();
  if (downloadPath) {
    UI_SetDownloadPath(downloadPath);
  }
}
else if (isElement("_search-content-download-item")) {
 let valueTosearch = getCurrentActiveDeviceElement().querySelector("._search-content-download-item-value").value.trim();
 if (!valueTosearch) {

   UI_SetDefaultDownloadPage()
   return;
  }
 UI_SetDownloadItemSearching();
let downloadHistory = Preference.downloads.GetAll();

let matchedItems = downloadHistory.filter(d => (d.title.trim().replace(" " , "").toLowerCase()).includes(valueTosearch.toLowerCase()));

if (matchedItems.length < 1 ||  downloadHistory.length < 1) {
  
  setTimeout(() => {
    UI_SetDownloadNoItemsFound();
  }, 1000);
  return;
}
let elements = [];
let isDesktop = false;
matchedItems.forEach(d => {
  let uiElement = null;
   if (d.status == Preference.downloads._DownloadStaus.downloading) {

uiElement = UI_DownloadProgress(isDesktop , true , false , false , false , null , d.title , d.id , d.url);
elements.push(uiElement)
}
else if (d.status == Preference.downloads._DownloadStaus.critical)  {
  
  
  uiElement = UI_DownloadProgress(isDesktop , false , true , false , false , null , d.title , d.id , d.url);
  elements.push(uiElement)
}
else if (d.status == Preference.downloads._DownloadStaus.complete) {
  
  uiElement = UI_DownloadProgress(
    isDesktop , false , false , true , false , d.location , d.title , d.id,
  d.url);
  
        elements.push(uiElement)
      }
      else {
        // failed
        uiElement = UI_DownloadProgress(isDesktop , false , false , false , true , d.location , d.title , d.id , d.url);
        elements.push(uiElement)
      }
})

setTimeout(() => {
  UI_SetDownloadItemSearchResult(elements)
}, 1000);

}
else if (isElement("_filter-btn")) {
  let btn = getElement("_filter-btn");
  if (btn.classList.contains("filter-btn--selected")) {
  let input = btn.closest(".header").querySelector("._home-search-input");
  input.setAttribute("data-search" , "URL");  
  input.placeholder = "Paste a Url"
  btn.classList.remove("filter-btn--selected")
  input.focus();
  return;
}
let filterBy = btn.getAttribute("data-filter-by");
let input = btn.closest(".header").querySelector("._home-search-input");
input.setAttribute("data-search" , filterBy);
input.placeholder = "Search"
  document.querySelectorAll("._filter-btn").forEach(fBtn => {
    if (fBtn == btn) {
      if (!fBtn.classList.contains("filter-btn--selected"))
      fBtn.classList.add("filter-btn--selected")
    
    }
    else {
      
      fBtn.classList.remove("filter-btn--selected")
    }
  })
  input.focus();
}

// :click:
})
function UI_SetDownloadPath(path = Preference.downloads.preferedLocation) {
  path = "/" + path;
  document.querySelector("._download-location-preference").textContent = path;
}
function UI_PhoneShortMoreDetailMenu(state = false , data) {
  if (state) {

    document.querySelectorAll("._short--visible")
    .forEach(vs => {
      let page = vs.closest("._page");
      if (!page.classList.contains("_phone-more-short-details--active")) {
        page.classList.add("_phone-more-short-details--active")
      }
    })

    return;
  }
document.querySelectorAll("._short--visible")
    .forEach(vs => {
      let page = vs.closest("._page");
      
        page.classList.remove("_phone-more-short-details--active")
      
    })
  return;
}
function MODAL_UI__stringViewer(state = false, title = null , modalValue) {
  if (state) {

    document.querySelectorAll("._string-viewer-modal").forEach(ele => {
      
  if (title)
  ele.querySelector("._title").textContent = title
if (modalValue)
  ele.querySelector("._value").textContent = modalValue

  if (!ele.classList.contains("_string-viewer--open"))
  ele.classList.add("_string-viewer--open")
})
return true;
}
  document.querySelectorAll("._string-viewer-modal").forEach(ele => {
      
  
  ele.querySelector("._title").textContent = ""

  ele.querySelector("._value").textContent = ""
  ele.classList.remove("_string-viewer--open")
})

}

const NexaSearchValueHistory = {
  add: (value , isUrl = true) => {
    let history = localStorage.getItem("search-value-history");
    if (!history) {
      let valueToSet = JSON.stringify([{"value": value , type:  isUrl ? "URL" : "SUGGEST"}]);
      localStorage.setItem("search-value-history" , valueToSet)
      return;
    }
    let historyArray = JSON.parse(history);
    if (isUrl)
    historyArray = historyArray.filter(h => h.video != value && h.isUrl)
  else 
    historyArray = historyArray.filter(h => h.video != value && !h.isUrl)
    historyArray.push({"value": value , type:  isUrl ? "URL" : "SUGGEST"});
    let settingString = JSON.stringify(historyArray);
    localStorage.setItem("search-value-history" , settingString)
  },
  getAll: () => {
    let history = localStorage.getItem("search-value-history");
    if (history) {

      
      let historyArray = JSON.parse(history);
      return historyArray
    }
    return null;
  }
}
// =====================================================================
// DESCRIPTION: loaded AFTER the video starts, then handed to your function
// =====================================================================
const descriptionCache = new Map();   // id -> Promise<{ ok, description, error? }>

function ytDecodeEscapes(s) {
  const map = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" };
  return s.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([\s\S]))/g, (m, x, u, c) => {
    if (x) return String.fromCharCode(parseInt(x, 16));
    if (u) return String.fromCharCode(parseInt(u, 16));
    return c in map ? map[c] : c;
  });
}

function ytReadJsonVar(html, name) {
  let idx = html.indexOf(name);
  while (idx !== -1) {
    let p = idx + name.length;
    const m = html.slice(p, p + 30).match(/^["'\]]*\s*=\s*/);
    if (m) {
      p += m[0].length;
      const ch = html[p];
      if (ch === "{") {                                       // plain object
        let depth = 0, inStr = false, esc = false;
        for (let i = p; i < html.length; i++) {
          const c = html[i];
          if (inStr) {
            if (esc) esc = false;
            else if (c === "\\") esc = true;
            else if (c === '"') inStr = false;
          } else if (c === '"') inStr = true;
          else if (c === "{") depth++;
          else if (c === "}" && --depth === 0) {
            try { return JSON.parse(html.slice(p, i + 1)); } catch (e) {}
            break;
          }
        }
      } else if (ch === "'" || ch === '"') {                  // quoted string with escapes
        let i = p + 1;
        while (i < html.length && html[i] !== ch) { if (html[i] === "\\") i++; i++; }
        try { return JSON.parse(ytDecodeEscapes(html.slice(p + 1, i))); } catch (e) {}
      }
    }
    idx = html.indexOf(name, idx + name.length);
  }
  return null;
}
function ytFindKey(node, key) {
  if (!node || typeof node !== "object") return null;
  if (node[key]) return node[key];
  for (const k in node) {
    const r = ytFindKey(node[k], key);
    if (r) return r;
  }
  return null;
}
function ytReadLikes(html) {
  const patterns = [
    /"likeCountIfLiked":\{"content":"([^"]+)"/,
    /"likeCountIfIndifferent":\{"content":"([^"]+)"/,
    /"expandedLikeCountIfIndifferent":\{"content":"([^"]+)"/,
    /like this video along with ([\d,\.]+) other people/,
    /"likeCount":"(\d+)"/
  ];
  for (const p of patterns) {
    const m = html.match(p);
    if (m) return m[1];
  }
  return "N/A";
}
/**
 * Never throws. Returns { ok, description, error? }.
 * wantChannel = true (shorts only) also returns { channel, channelImage }.
 * Cached per video id after a success.
 */
function getVideoDescription(urlOrId, wantChannel = false) {
  const id = extractVideoId(urlOrId);
  if (!id) return Promise.resolve({ ok: false, description: "", error: "No video ID in: " + urlOrId });

  const cacheKey = id + (wantChannel ? ":short" : ":video");
  if (descriptionCache.has(cacheKey)) return descriptionCache.get(cacheKey);

  const p = (async () => {
    try {
      const res = await fetch("https://www.youtube.com/watch?v=" + id, {
        credentials: "include",
        headers: {
          "Accept-Language": "en-US,en;q=0.9",
          "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
          "Cookie": "SOCS=CAI; CONSENT=YES+cb"
        }
      });
      if (!res.ok) throw new Error("YouTube returned status " + res.status);
      const html = await res.text();

      const details = ytReadJsonVar(html, "ytInitialPlayerResponse")?.videoDetails;
      if (!details) throw new Error("No video details found (private, removed or blocked?)");

      const result = { ok: true, description: details.shortDescription || "" };

      // channel info is only read for shorts (videos already have it from the feed)
      if (wantChannel) {
        result.channel = details.author || "";
                result.likes = ytReadLikes(html);
        const initial = ytReadJsonVar(html, "ytInitialData");
        const owner = initial && (ytFindKey(initial, "videoOwnerRenderer") || ytFindKey(initial, "slimOwnerRenderer"));
        const thumbs = owner?.thumbnail?.thumbnails || owner?.thumbnail?.sources || [];
        let channelImage = thumbs.length ? thumbs[thumbs.length - 1].url : "";
        if (channelImage.startsWith("//")) channelImage = "https:" + channelImage;
        result.channelImage = channelImage;
      }
      return result;
    } catch (err) {
      return { ok: false, description: "", error: (err && err.message) ? err.message : String(err) };
    }
  })();

  descriptionCache.set(cacheKey, p);
  p.then((r) => { if (!r.ok) descriptionCache.delete(cacheKey); });   // failed? allow a retry next time
  return p;
}

/**
 * Call this right after you start playing something.
 * type is optional: "VIDEO" or "SHORT". If you leave it out, it is read from the url (/shorts/).
 */
async function loadDescription(url, type) {
  const id = extractVideoId(url);
  if (!id) return;
  const isShort = type ? type === "SHORT" : /\/shorts\//.test(String(url));
  internalTrace.currentDescriptionId = id;

  const result = await getVideoDescription(id, isShort);
  if (!result.ok) { console.warn("Description failed:", result.error); return; }

  // keep it in internalTrace even if the user has already moved on
  internalTrace.descriptions = internalTrace.descriptions || {};
  internalTrace.descriptions[id] = result.description;
  [...internalTrace.homeFeedVideos, ...internalTrace.shortPlaylist].forEach((v) => {
    if (v.id !== id) return;
    v.description = result.description;
      if (isShort) {
      if (!v.channel && result.channel) v.channel = result.channel;
      if (!v.channelImage && result.channelImage) v.channelImage = result.channelImage;
      if (result.likes && result.likes !== "N/A") v.likes = result.likes;
    }
  });

  if (internalTrace.currentDescriptionId !== id) return;   // a newer video started: do not touch the UI
  onDescriptionLoaded(result.description, url);
    if (isShort) {
    onChannelLoaded(result.channel, result.channelImage, url);
    onLikesLoaded(result.likes, url);
  }
}

// =====================================================================
// YOUR FUNCTION: called when a description has loaded
// =====================================================================
// called when the like count of the playing short is known
function onLikesLoaded(likes, url) {
  if (!likes || likes === "N/A") return;
  document.querySelectorAll(`._page[data-page="WATCH_SHORT"] ._likes-value`).forEach((el) => {
    el.textContent = likes;
  });
}
// called when the channel of the playing video/short is known

function onChannelLoaded(channel, channelImage, url) {
  if (!channel && !channelImage) return;
  const page = "WATCH_SHORT";

  document.querySelectorAll(`._page[data-page="${page}"] ._short-channel-name`).forEach((el) => {   // <- PLACEHOLDER class
    el.textContent = channel;
  });
  document.querySelectorAll(`._page[data-page="${page}"] ._short-channel-img`).forEach((el) => {    // <- PLACEHOLDER class
    if (channelImage) el.style.backgroundImage = `url('${channelImage}')`;
  });
}
function onDescriptionLoaded(description, url) {
  // description is plain text (may contain \n and may be ""), url is the video/short url you passed in
  
  internalTrace.currentDescription = { url, description };
  let videoPage = document.querySelectorAll(`._page--active[data-page="WATCH_VIDEO"][data-content-url="${CSS.escape(url)}"]`)  
  if (videoPage.length == 0) {
    
    let shortPage = document.querySelectorAll(`._page--active[data-page="WATCH_SHORT"] ._short--visible[data-url="${CSS.escape(url)}"]`)
    if (shortPage.length == 0) 
      // Failed to find place to show description
    return;
    
      shortPage.forEach(sPage => {
        let isFromPhone = isFromLayout(layouts.phone , sPage);
        if (isFromPhone) {
          
          sPage.closest("._page--active").querySelector("._description").setAttribute("data-value" , description)
        }
        else {
          // get pc's short page description element and either set textcontent of it or 
          // data-value 
        }
      })
      return;
  }
  videoPage.forEach(vPage => {
    let isFromPhone = isFromLayout(layouts.phone , vPage);
        if (isFromPhone) {
         vPage.querySelector("._watch-desc ._watch-content-text").textContent = description;
        }
        else {
          // get pc's short page description element and either set textcontent of it or 
          // data-value.
          // assuming for now this is where element in pc will be present
          vPage.querySelector("._watch-desc ._watch-content-text").textContent = description;
        }
  })
  return
  
}
// =====================================================================
// LOCAL STORAGE: what the user watched in Nexatube + the cached home feed
// =====================================================================
const Nexatube_Store = (() => {
  const HISTORY_KEY = "nexatube:history";
  const FEED_KEY = "nexatube:homeFeed";
  const MAX_HISTORY = 200;

  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function getHistory() {
    const history = read(HISTORY_KEY, []);
    return Array.isArray(history) ? history : [];
  }

  return {
    /** Newest first. Empty array means the user has not watched anything yet. */
    GetHistory: getHistory,

    /** Call this when the user opens/plays a video in Nexatube. */
    AddWatched: (video) => {
      if (!video || !video.id) return;
      const history = getHistory().filter((v) => v.id !== video.id);
      history.unshift({
        id: video.id,
        title: video.title || "",
        channel: video.channel || "",
        thumbnail: video.thumbnail || "",
        time: Date.now()
      });
      write(HISTORY_KEY, history.slice(0, MAX_HISTORY));
    },

    ClearHistory: () => { try { localStorage.removeItem(HISTORY_KEY); } catch (e) {} },

    GetFeedCache: (maxAgeMs) => {
      const cache = read(FEED_KEY, null);
      if (!cache || !Array.isArray(cache.videos) || cache.videos.length === 0) return null;
      if (Date.now() - cache.time > maxAgeMs) return null;
      return cache;
    },

    SetFeedCache: (source, videos) => { write(FEED_KEY, { time: Date.now(), source, videos }); },

    ClearFeedCache: () => { try { localStorage.removeItem(FEED_KEY); } catch (e) {} }
  };
})();

// =====================================================================
// HOME FEED: personalized from local history, else the logged-out home page
// Returns { ok, source: "personalized" | "logged-out", fromCache, videos, error? }
// =====================================================================
async function getHomeFeed(options = {}) {
  // ---------- settings (change these here) ----------
  const SHORTS_PER_TOPIC = 2;
  const DEFAULT_TOPICS = ["trending today", "popular music", "gaming", "technology news", "funny videos", "sports highlights", "movie trailers", "cooking"];
const DEFAULT_TOPIC_COUNT = 4;   // how many random topics to search each time
  const REFRESH = !!options.refresh;                 // true = ignore the cache
  const byExtension = options.byExtension ?? !isApp;
  const FEED_SIZE = 20;                              // videos in the feed
  const PER_TOPIC = 6;                               // videos taken from each topic search
  const TOPIC_CHANNELS = 2;                          // how many favourite channels to search
  const TOPIC_KEYWORD_QUERIES = 2;                   // how many 2-word keyword searches
  const CACHE_MS = 3 * 60 * 60 * 1000;               // keep the feed for 3 hours
  const STOP_WORDS = new Set([
    "the", "and", "for", "with", "from", "this", "that", "official", "video", "music", "full",
    "new", "how", "you", "your", "are", "was", "what", "why", "best", "top", "episode", "part",
    "live", "feat", "versus", "trailer", "lyrics", "audio"
  ]);

  const history = Nexatube_Store.GetHistory();
  const watchedIds = new Set(history.map((v) => v.id));
  const wantedSource = history.length > 0 ? "personalized" : "logged-out";

  function dropWatched(videos) {
    return videos.filter((v) => !watchedIds.has(v.id));
  }

  // Picks favourite channels and keywords, with recent watches counting more
  function pickTopics() {
    const channelScore = {};
    const wordScore = {};
    history.forEach((v, i) => {
      const weight = 1 / (1 + i / 10);               // newest = 1, older ones fade
      if (v.channel) channelScore[v.channel] = (channelScore[v.channel] || 0) + weight;
      String(v.title || "").toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w.length > 2 && !/^\d+$/.test(w) && !STOP_WORDS.has(w))
        .forEach((w) => { wordScore[w] = (wordScore[w] || 0) + weight; });
    });
    const top = (scores, n) =>
      Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, n).map((e) => e[0]);

    const topics = top(channelScore, TOPIC_CHANNELS);
    const words = top(wordScore, TOPIC_KEYWORD_QUERIES * 2);
    for (let i = 0; i < words.length; i += 2) topics.push(words.slice(i, i + 2).join(" "));

    const seen = new Set();
    return topics.filter((t) => {
      const key = t.toLowerCase();
      if (!t.trim() || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // Takes one video from each topic in turn, skipping duplicates and watched videos
  function mixResults(lists) {
    const out = [];
    const seen = new Set(watchedIds);
    for (let i = 0; out.length < FEED_SIZE && lists.some((l) => i < l.length); i++) {
      for (const list of lists) {
        const v = list[i];
        if (v && !seen.has(v.id)) {
          seen.add(v.id);
          out.push(v);
        }
        if (out.length >= FEED_SIZE) break;
      }
    }
    return out;
  }

  // ---------- 1) cached feed ----------
  if (!REFRESH) {
    const cache = Nexatube_Store.GetFeedCache(CACHE_MS);
    if (cache && cache.source === wantedSource) {
      const videos = dropWatched(cache.videos);
      if (videos.length > 0) return { ok: true, source: cache.source, fromCache: true, videos };
    }
  }

  // ---------- 2) personalized feed (the user has watched something) ----------
  if (history.length > 0) {
    const topics = pickTopics();
    const results = await Promise.all(
      topics.map((topic) =>
        Youtube_API.GetSearchResults(topic, byExtension, { maxResults: PER_TOPIC, maxShorts: SHORTS_PER_TOPIC, withLikes: false })
      )
    );
    const videos = mixResults(results.filter((r) => r.ok).map((r) => r.videos));
    if (videos.length > 0) {
      Nexatube_Store.SetFeedCache("personalized", videos);
      return { ok: true, source: "personalized", fromCache: false, videos };
    }
    // every topic search failed or gave nothing: fall through to the logged-out home page
  }

    // ---------- 3) logged-out feed ----------
  // First try YouTube's own logged-out home page...
  const home = await Youtube_API.GetHomePageVideos(byExtension, { maxResults: FEED_SIZE, maxShorts: 6, withLikes: false });
  if (home.ok) {
    const videos = dropWatched(home.videos);
    if (videos.length > 0) {
      Nexatube_Store.SetFeedCache("logged-out", videos);
      return { ok: true, source: "logged-out", fromCache: false, videos };
    }
  }

  // ...YouTube often returns an empty home page for logged-out users, so fall back to topic searches
  const picks = [...DEFAULT_TOPICS].sort(() => Math.random() - 0.5).slice(0, DEFAULT_TOPIC_COUNT);
  const topicResults = await Promise.all(
    picks.map((topic) =>
      Youtube_API.GetSearchResults(topic, byExtension, { maxResults: PER_TOPIC, maxShorts: SHORTS_PER_TOPIC, withLikes: false })
    )
  );
  const fallbackVideos = mixResults(topicResults.filter((r) => r.ok).map((r) => r.videos));
  if (fallbackVideos.length > 0) {
    Nexatube_Store.SetFeedCache("logged-out", fallbackVideos);
    return { ok: true, source: "logged-out", fromCache: false, videos: fallbackVideos };
  }

  return {
    ok: false, source: "logged-out", fromCache: false, videos: [],
    error: (home.error || "No videos found.") + " | topic searches: " + (topicResults.find((r) => !r.ok)?.error || "empty")
  };
}

function UI_GenerateVideo(desktop = true , data = {}) {
  if (desktop) {

    return;
  }
  let video = document.createElement("section");
  video.className = "phone-video _home-feed-video ";
  let durationStat = ""
  if (data.isLive) {
    video.classList.add("_phone-video-live")
    durationStat = `
    <button class="_duration">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 576 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M96 64c-35.3 0-64 28.7-64 64l0 256c0 35.3 28.7 64 64 64l256 0c35.3 0 64-28.7 64-64l0-256c0-35.3-28.7-64-64-64L96 64zM464 336l73.5 58.8c4.2 3.4 9.4 5.2 14.8 5.2 13.1 0 23.7-10.6 23.7-23.7l0-240.6c0-13.1-10.6-23.7-23.7-23.7-5.4 0-10.6 1.8-14.8 5.2L464 176 464 336z"/></svg>
    <span class="_duration-value">LIVE</span>
</button>
    `
  }
  else {
     durationStat = `<button class="_duration">

  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M256 0a256 256 0 1 1 0 512 256 256 0 1 1 0-512zM232 120l0 136c0 8 4 15.5 10.7 20l96 64c11 7.4 25.9 4.4 33.3-6.7s4.4-25.9-6.7-33.3L280 243.2 280 120c0-13.3-10.7-24-24-24s-24 10.7-24 24z"/></svg>
  <span class="_duration-value">${data.duration}</span>
</button>
`
  }


  video.innerHTML = `
  <section data-url="${data.url}" class="head _watch-video-trigger">
      <section class="img">
        <img src="${data.thumbnail}" class="_phone-video-thumbnail" alt="">
      </section>
      <h1 class="_phone-video-title _title _string-viewer" data-title="Video Title">${data.title}</h1>
    </section>
    
    <a href="" class="channel">
      <section data-channel-url="${data.channelImage}" class="_phone-video-channel-img img _channel-img"
       style="background-image: url('${data.channelImage}');"></section>
      <h1 class="_channel-name">${data.channel}</h1>
    </a>
    <section class="phone-video-foot">
      <section class="phone-video-details">
${durationStat}
<button class="_likes">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M80 160c17.7 0 32 14.3 32 32l0 256c0 17.7-14.3 32-32 32l-48 0c-17.7 0-32-14.3-32-32L0 192c0-17.7 14.3-32 32-32l48 0zM270.6 16C297.9 16 320 38.1 320 65.4l0 4.2c0 6.8-1.3 13.6-3.8 19.9L288 160 448 160c26.5 0 48 21.5 48 48 0 19.7-11.9 36.6-28.9 44 17 7.4 28.9 24.3 28.9 44 0 23.4-16.8 42.9-39 47.1 4.4 7.3 7 15.8 7 24.9 0 22.2-15 40.8-35.4 46.3 2.2 5.5 3.4 11.5 3.4 17.7 0 26.5-21.5 48-48 48l-87.9 0c-36.3 0-71.6-12.4-99.9-35.1L184 435.2c-15.2-12.1-24-30.5-24-50l0-186.6c0-14.9 3.5-29.6 10.1-42.9L226.3 43.3C234.7 26.6 251.8 16 270.6 16z"/></svg>
  <span class="_likes-value">${data.likes}</span>
</button>
<button class="_views">
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 576 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M288 32c-80.8 0-145.5 36.8-192.6 80.6-46.8 43.5-78.1 95.4-93 131.1-3.3 7.9-3.3 16.7 0 24.6 14.9 35.7 46.2 87.7 93 131.1 47.1 43.7 111.8 80.6 192.6 80.6s145.5-36.8 192.6-80.6c46.8-43.5 78.1-95.4 93-131.1 3.3-7.9 3.3-16.7 0-24.6-14.9-35.7-46.2-87.7-93-131.1-47.1-43.7-111.8-80.6-192.6-80.6zM144 256a144 144 0 1 1 288 0 144 144 0 1 1 -288 0zm144-64c0 35.3-28.7 64-64 64-11.5 0-22.3-3-31.7-8.4-1 10.9-.1 22.1 2.9 33.2 13.7 51.2 66.4 81.6 117.6 67.9s81.6-66.4 67.9-117.6c-12.2-45.7-55.5-74.8-101.1-70.8 5.3 9.3 8.4 20.1 8.4 31.7z"/></svg>
  <span class="_views-value">${data.views}</span>
</button>
      </section>
      <button class="phone-video-opt">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 448 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M0 256a56 56 0 1 1 112 0 56 56 0 1 1 -112 0zm168 0a56 56 0 1 1 112 0 56 56 0 1 1 -112 0zm224-56a56 56 0 1 1 0 112 56 56 0 1 1 0-112z"/></svg>
      </button>
    </section>`
  // phone element
  return video;
  
}
function UI_MakeShortInGallery(data = [] , desktop = true) {
  if (desktop) {
    // need to decide gallery element in pc when making pc port
  let gallery = document.createElement("section");
gallery.className = "short-gallery _short-gallery";
  data.forEach(dat => {
   let short = UI_GenerateShort(false , dat);
   gallery.appendChild(short)
  })
  return gallery;
  }
let gallery = document.createElement("section");
gallery.className = "short-gallery _short-gallery";
  data.forEach(dat => {
   let short = UI_GenerateShort(false , dat);
   gallery.appendChild(short)
  })
  return gallery;
}
function UI_GenerateShort(desktop = true , data = {}) {
  if (desktop) {

    return;
  }
  let short = document.createElement("section");
  short.className = "home-short _home-feed-short ";
  short.setAttribute("data-url" , data.url)
  short.style.setProperty("--img" , `url(${data.thumbnail})`)
  short.innerHTML = `
  <section class="head _short-watch-trigger">
      <section class="img"> 

      </section>
      <h1 class="_string-viewer _title " data-title="Short Title">
      ${data.title}</h1>
    </section>
    <section class="row">

      <section class="short-views">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 576 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M288 32c-80.8 0-145.5 36.8-192.6 80.6-46.8 43.5-78.1 95.4-93 131.1-3.3 7.9-3.3 16.7 0 24.6 14.9 35.7 46.2 87.7 93 131.1 47.1 43.7 111.8 80.6 192.6 80.6s145.5-36.8 192.6-80.6c46.8-43.5 78.1-95.4 93-131.1 3.3-7.9 3.3-16.7 0-24.6-14.9-35.7-46.2-87.7-93-131.1-47.1-43.7-111.8-80.6-192.6-80.6zM144 256a144 144 0 1 1 288 0 144 144 0 1 1 -288 0zm144-64c0 35.3-28.7 64-64 64-11.5 0-22.3-3-31.7-8.4-1 10.9-.1 22.1 2.9 33.2 13.7 51.2 66.4 81.6 117.6 67.9s81.6-66.4 67.9-117.6c-12.2-45.7-55.5-74.8-101.1-70.8 5.3 9.3 8.4 20.1 8.4 31.7z"/></svg>
  <span class="_views-value">${data.views.replace("views" , "")}</span>
      </section>
      <section class="opt">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M64 144a56 56 0 1 1 0-112 56 56 0 1 1 0 112zm0 224c30.9 0 56 25.1 56 56s-25.1 56-56 56-56-25.1-56-56 25.1-56 56-56zm56-112c0 30.9-25.1 56-56 56s-56-25.1-56-56 25.1-56 56-56 56 25.1 56 56z"/></svg>
      </section>
    </section>
  `
  
  return short;
  
}
function isFromLayout(layoutName , element) {
  return element.closest(".___layout").getAttribute("data-layout") == layoutName
}

const likesPromises = new Map();

function loadLikes(videoId) {
  if (likesPromises.has(videoId)) return likesPromises.get(videoId);

  const cached = localStorage.getItem("nexatube:likes:" + videoId);
  if (cached) return Promise.resolve(cached);

  const p = (async () => {
    try {
      const res = await fetch("https://www.youtube.com/watch?v=" + videoId, {
        credentials: "include",
        headers: {
          "Accept-Language": "en-US,en;q=0.9",
          "Cookie": "SOCS=CAI; CONSENT=YES+cb"
        }
      });
      if (!res.ok) return "N/A";
      const html = await res.text();
      const patterns = [
        /"likeCountIfLiked":\{"content":"([^"]+)"/,
        /"likeCountIfIndifferent":\{"content":"([^"]+)"/,
        /"expandedLikeCountIfIndifferent":\{"content":"([^"]+)"/,
        /like this video along with ([\d,\.]+) other people/,
        /"likeCount":"(\d+)"/
      ];
      for (const pattern of patterns) {
        const m = html.match(pattern);
        if (m) {
          localStorage.setItem("nexatube:likes:" + videoId, m[1]);
          return m[1];
        }
      }
    } catch (e) {}
    return "N/A";
  })();

  likesPromises.set(videoId, p);
  return p;
}
function enablePullToRefresh(container, { threshold = 70, onPull, onReady, onCancel, onRefresh } = {}) {
  let startY = null;     // where the finger started pulling (null = not pulling)
  let ready = false;     // true once pulled past the threshold

  container.addEventListener("touchstart", (e) => {
    // only start tracking if we're exactly at the top
    startY = container.scrollTop <= 0 ? e.touches[0].clientY : null;
    ready = false;
  }, { passive: true });

  container.addEventListener("touchmove", (e) => {
    // user scrolled down a bit, so stop tracking
    if (container.scrollTop > 0) { startY = null; return; }

    // user reached the top mid-gesture, so start tracking from here
    if (startY === null) startY = e.touches[0].clientY;

    const distance = e.touches[0].clientY - startY;

    if (distance <= 0) {
      // finger moved back up, so cancel
      if (ready) { ready = false; onCancel && onCancel(); }
      return;
    }

    // user is pulling down while already at the top
    e.preventDefault();                       // stop the browser's own overscroll/refresh
    onPull && onPull(distance);

    if (distance >= threshold && !ready) {
      ready = true;
      onReady && onReady();                   // show "Release to refresh feed"
    } else if (distance < threshold && ready) {
      ready = false;
      onCancel && onCancel();                 // pulled back under the threshold
    }
  }, { passive: false });                     // must be false for preventDefault to work

  function end() {
    if (ready) onRefresh && onRefresh();      // finger released after being ready
    else if (startY !== null) onCancel && onCancel();
    startY = null;
    ready = false;
  }
  container.addEventListener("touchend", end);
  container.addEventListener("touchcancel", () => {
    if (ready) onCancel && onCancel();
    startY = null; ready = false;
  });
}


  enablePullToRefresh(document.querySelector(".phone-layout ._phone-home-content-container"), {
    threshold: 70,
    onReady:  () => showRefreshHint("Release to refresh feed"),
    onCancel: () => hideRefreshHint(),
    onRefresh: async () => {
      showRefreshHint("Refreshing...");
      await refreshFeed();
      hideRefreshHint();
    }
  });
  function showRefreshHint(msg) {
    let feed =document.querySelector("._phone-home-content-container");
    feed.classList.add("_phone-feed-stuck")
    
    document.querySelector(".phone-release-message").classList.add("_phone-release-message--active");
    document.querySelector(".phone-layout").classList.add("_phone-refresh-bar--active")
    if (msg)  {
       document.querySelector(".phone-release-message").textContent = msg;
    }
  }
  function hideRefreshHint() {
    let feed =document.querySelector("._phone-home-content-container");
    feed.classList.remove("_phone-feed-stuck")
    document.querySelector(".phone-release-message").classList.remove("_phone-release-message--active");
    document.querySelector(".phone-layout").classList.remove("_phone-refresh-bar--active")
  }
 async function refreshFeed() {
  document.querySelectorAll("._phone-home-content-container ._home-feed-video, ._phone-home-content-container ._short-gallery")
    .forEach(el => el.remove());
    internalTrace.shortPlaylist = [];

  const feed = await getHomeFeed({ refresh: true });
  if (feed.ok) await renderFeed(feed);
  else { alert(feed.error); console.warn("Home feed failed:", feed.error); }
}


// =====================================================================
// SHARED: load the YouTube API once for all players
// =====================================================================
let ytApiPromise = null;
function loadYouTubeApi() {
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    if (window.YT && window.YT.Player) return resolve();

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previous === "function") previous();
      resolve();
    };

    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { ytApiPromise = null; reject(new Error("Could not load YouTube API")); };
    document.head.appendChild(s);
  });
  return ytApiPromise;
}
// =====================================================================
// SHORT PLAYER: plays a short INSIDE the element you pass to play()
// =====================================================================
function createShortPlayer() {
  let yt = null;
  let ready = false;
  let queue = [];
  let layer = null;        // div created inside the target element
  let target = null;       // the element the player currently lives in
  let currentId = null;
  let token = 0;           // guards against fast, overlapping play() calls

  function extractId(input) {
    input = String(input || "").trim();
    if (/^[\w-]{11}$/.test(input)) return input;
    const m = input.match(/(?:[?&]v=|youtu\.be\/|embed\/|shorts\/|live\/|\/v\/)([\w-]{11})/);
    return m ? m[1] : null;
  }

  function run(fn) {
    if (ready && yt) { try { return fn(yt); } catch (e) { console.warn("ShortPlayer error:", e); } }
    else queue.push(fn);
  }

  function flush() {
    const q = queue; queue = [];
    q.forEach((fn) => { try { fn(yt); } catch (e) { console.warn("ShortPlayer error:", e); } });
  }

  function teardown() {
    if (yt) { try { yt.destroy(); } catch (e) {} }
    if (layer) layer.remove();
    yt = null; layer = null; target = null; currentId = null;
    ready = false; queue = [];
  }

  function build(element, id, start, o) {
    layer = document.createElement("div");
    layer.className = "short-player-layer";
    element.appendChild(layer);

    const slot = document.createElement("div");
    layer.appendChild(slot);

    const vars = {
      playsinline: 1,
      rel: 0,
      modestbranding: 1,
      autoplay: o.autoplay === false ? 0 : 1,
      controls: o.controls ? 1 : 0,
      start: start || 0
    };
    if (o.loop !== false) { vars.loop = 1; vars.playlist = id; }
    if (/^https?:/.test(location.origin)) vars.origin = location.origin;

    ready = false;
    yt = new YT.Player(slot, {
      width: "100%",
      height: "100%",
      videoId: id,
      playerVars: vars,
      events: {
        onReady: (e) => {
          ready = true;
          if (o.mute) e.target.mute();
          flush();
        },
        onStateChange: (e) => { if (o.onState) o.onState(e.data); },
        onError: (e) => { if (o.onState) o.onState("error:" + e.data); }
      }
    });
  }

  return {
    /**
     * @param {string} urlOrId   YouTube URL or 11-char id
     * @param {Element} element  the element the short plays inside
     * @param {number} [startSeconds=0]
     * @param {{loop?: boolean, mute?: boolean, controls?: boolean, autoplay?: boolean, onState?: Function}} [options]
     */
    async play(urlOrId, element, startSeconds = 0, options = {}) {
      if (!(element instanceof Element)) {
        console.warn("ShortPlayer.play(url, element): element is required");
        return false;
      }
      const id = extractId(urlOrId);
      if (!id) { console.warn("Invalid YouTube URL/ID:", urlOrId); return false; }

      const myToken = ++token;
      await loadYouTubeApi();
      if (myToken !== token) return false;       // a newer play() call replaced this one

      const sameSpot = target === element && layer && layer.isConnected && yt;

      if (sameSpot) {
        if (currentId === id) { run((p) => { p.seekTo(startSeconds, true); p.playVideo(); }); }
        else { run((p) => p.loadVideoById({ videoId: id, startSeconds })); }
        currentId = id;
        return true;
      }

      // different element: remove the old player and build a new one inside the new element
      teardown();
      target = element;
      currentId = id;
      build(element, id, startSeconds, options);
      return true;
    },

    resume() { run((p) => p.playVideo()); },
    pause()  { run((p) => p.pauseVideo()); },
    toggle() { run((p) => p.getPlayerState() === 1 ? p.pauseVideo() : p.playVideo()); },
    seekTo(sec) { run((p) => p.seekTo(sec, true)); },
    mute()   { run((p) => p.mute()); },
    unmute() { run((p) => p.unMute()); },
    toggleMute() { run((p) => p.isMuted() ? p.unMute() : p.mute()); },
    isPlaying() { return ready && yt.getPlayerState() === 1; },

    destroy() { token++; teardown(); }
  };
}

// =====================================================================
// PLAYER FACTORY: call it once per player you want
// =====================================================================
function createNexaPlayer(hostSelector) {
  let yt = null;
  let ready = false;
  let queue = [];
  let stateListeners = [];

  function extractId(input) {
    input = String(input || "").trim();
    if (/^[\w-]{11}$/.test(input)) return input;
    const m = input.match(/(?:[?&]v=|youtu\.be\/|embed\/|shorts\/|live\/|\/v\/)([\w-]{11})/);
    return m ? m[1] : null;
  }

  function extractStart(input) {
    const m = String(input).match(/[?&#](?:t|start)=(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  function run(fn) {
    if (ready && yt) { try { return fn(yt); } catch (e) { console.warn("Player error:", e); } }
    else queue.push(fn);
  }

  function flush() {
    const q = queue; queue = [];
    q.forEach((fn) => { try { fn(yt); } catch (e) { console.warn("Player error:", e); } });
  }

  function isAlive() {
    return !!(yt && yt.getIframe && yt.getIframe() && yt.getIframe().isConnected);
  }

  function build(videoId, startSeconds, autoplay, loop) {
    const host = document.querySelector(hostSelector);
    if (!host) { console.warn("Player host not found: " + hostSelector); return; }

    host.innerHTML = "";
    const slot = document.createElement("div");
    host.appendChild(slot);

    const vars = {
      playsinline: 1, rel: 0, modestbranding: 1,
      autoplay: autoplay ? 1 : 0,
      start: startSeconds || 0
    };
    if (loop) { vars.loop = 1; vars.playlist = videoId; }   // loop needs playlist = same id
    if (/^https?:/.test(location.origin)) vars.origin = location.origin;

    ready = false;
    yt = new YT.Player(slot, {
      width: "100%",
      height: "100%",
      videoId,
      playerVars: vars,
      events: {
        onReady: () => { ready = true; flush(); },
        onStateChange: (e) => stateListeners.forEach((cb) => cb(e.data)),
        onError: (e) => stateListeners.forEach((cb) => cb("error:" + e.data))
      }
    });
  }

  return {
    async play(urlOrId, startSeconds, options = {}) {
      const id = extractId(urlOrId);
      if (!id) { console.warn("Invalid YouTube URL/ID:", urlOrId); return false; }
      const start = startSeconds ?? extractStart(urlOrId);

      await loadYouTubeApi();

      if (!isAlive()) {
        yt = null; ready = false; queue = [];
        build(id, start, true, options.loop);
      } else {
        run((p) => p.loadVideoById({ videoId: id, startSeconds: start }));
      }
      return true;
    },

    async cue(urlOrId, startSeconds = 0, options = {}) {
      const id = extractId(urlOrId);
      if (!id) return false;
      await loadYouTubeApi();
      if (!isAlive()) { yt = null; ready = false; queue = []; build(id, startSeconds, false, options.loop); }
      else run((p) => p.cueVideoById({ videoId: id, startSeconds }));
      return true;
    },

    resume()  { run((p) => p.playVideo()); },
    pause()   { run((p) => p.pauseVideo()); },
    stop()    { run((p) => p.stopVideo()); },
    toggle()  { run((p) => p.getPlayerState() === 1 ? p.pauseVideo() : p.playVideo()); },

    seekTo(sec)            { run((p) => p.seekTo(sec, true)); },
    skipForward(sec = 10)  { run((p) => p.seekTo(Math.min(p.getDuration() || Infinity, p.getCurrentTime() + sec), true)); },
    skipBackward(sec = 10) { run((p) => p.seekTo(Math.max(0, p.getCurrentTime() - sec), true)); },

    setVolume(v)  { run((p) => { p.setVolume(Number(v)); if (v > 0 && p.isMuted()) p.unMute(); }); },
    mute()        { run((p) => p.mute()); },
    unmute()      { run((p) => p.unMute()); },
    toggleMute()  { run((p) => p.isMuted() ? p.unMute() : p.mute()); },
    setSpeed(r)   { run((p) => p.setPlaybackRate(Number(r))); },

    fullscreen() {
      run((p) => {
        const el = p.getIframe();
        (el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen)?.call(el);
      });
    },
    exitFullscreen() {
      (document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen)?.call(document);
    },
    toggleFullscreen() {
      (document.fullscreenElement || document.webkitFullscreenElement) ? this.exitFullscreen() : this.fullscreen();
    },

    getTime()     { return ready ? yt.getCurrentTime() : 0; },
    getDuration() { return ready ? yt.getDuration() : 0; },
    getVolume()   { return ready ? yt.getVolume() : 0; },
    isPlaying()   { return ready && yt.getPlayerState() === 1; },
    isMuted()     { return ready && yt.isMuted(); },

    onState(cb)   { stateListeners.push(cb); },

    destroy() {
      if (yt) { try { yt.destroy(); } catch (e) {} }
      yt = null; ready = false; queue = [];
    }
  };
}

// =====================================================================
// YOUR PLAYERS
// =====================================================================
const Player = createNexaPlayer(".watch-video div");   // normal videos, unchanged
const ShortPlayer = createShortPlayer();               // shorts only
function UI_SetPhonePageBtnActive(music = false , home = true , settings = false) {
  if (music)
  document.querySelectorAll(".phone-layout ._app-page-btn")
  .forEach(btn => {
if (btn.getAttribute("data-page-name") == "MUSIC") {
  btn.classList.add("_app-page-btn--active")
}
else {
  btn.classList.remove("_app-page-btn--active")

}
  })
  else if (home) {
    document.querySelectorAll(".phone-layout ._app-page-btn")
  .forEach(btn => {
if (btn.getAttribute("data-page-name") == "HOME") {
  btn.classList.add("_app-page-btn--active")
}
else {
  btn.classList.remove("_app-page-btn--active")

}
  })
  }
  else if (settings) {
    document.querySelectorAll(".phone-layout ._app-page-btn")
  .forEach(btn => {
if (btn.getAttribute("data-page-name") == "SETTINGS") {
  btn.classList.add("_app-page-btn--active")
}
else {
  btn.classList.remove("_app-page-btn--active")

}
  })
  }
  else {
     document.querySelectorAll(".phone-layout ._app-page-btn")
  .forEach(btn => {

  btn.classList.remove("_app-page-btn--active")


  })
  }
}
  function setPage(pageName) {
    

let subPage = null;
    document.querySelectorAll("._page").forEach(page => {
      if (page.getAttribute("data-page") == pageName) {
        
        page.classList.add("_page--active")
if (page.classList.contains("_sub-setting-is-page--active")) {
 subPage = page.querySelector("._sub-setting-page--active").getAttribute("data-setting-page");
}
      }
      else {
        page.classList.remove("_page--active")
        
      }
    })
  
    if (subPage) {
      internalTrace.activePage = "SETTINGS>" + subPage
      return;
    }
    internalTrace.activePage = pageName;
  }
  function closePage(pageName) {
    
    document.querySelectorAll("._page").forEach(page => {
      if (page.getAttribute("data-page") == pageName) {
        
        page.classList.remove("_page--active")
        page.querySelectorAll("._watch-desc--open")
        .forEach(ele => ele.classList.remove("_watch-desc--open"))
       
      }
      
    })
    let activePage = getCurrentActiveDeviceElement().querySelector("._page--active");
    if (!activePage) {

      setPage("HOME")
      UI_SetPhonePageBtnActive(false , true , false)
      internalTrace.activePage = "HOME";
      return;
      
    }
   let activePageName = activePage.getAttribute("data-page");
   internalTrace.activePage = activePageName;
  }
  function setVideoWatchPage(state , data = {}) {
    if (state) {
      UI_SetPhonePageBtnActive(false , false , false)

document.querySelectorAll(`._page[data-page="WATCH_VIDEO"]`)
.forEach(page => {
  page.setAttribute("data-content-url" , data.url)
  page.querySelector("._watch-title").textContent = data.title;
  page.querySelector("._views-value").textContent = data.views;
  page.querySelector("._likes-value").textContent = data.likes;
  document.body.style.setProperty("--_watch-channel-image" , `url('${data.channelImage}')`)
  
  page.querySelector("._channel-name").textContent = data.channelName;
})

setPage("WATCH_VIDEO" , true);

      return;
    }
    document.body.style.setProperty("--_watch-channel-image" , `url('')`)
    document.querySelectorAll(`._page[data-page="WATCH_VIDEO"]`)
    .forEach(page => {
      
  
if (page.hasAttribute("data-content-url"))  
  page.removeAttribute("data-content-url")
page.querySelector("._watch-title").textContent = "";
page.querySelector("._views-value").textContent = "";
page.querySelector("._likes-value").textContent = "";

page.querySelector("._channel-name").textContent = "";
page.classList.remove("_page--active")

})


  }
  // ---------- receiving shared links from other apps (Android share menu) ----------
function getShareReceiver() {
  const C = window.Capacitor;
  if (!C) return null;
  return (C.Plugins && C.Plugins.ShareReceiver) || (C.registerPlugin && C.registerPlugin("ShareReceiver")) || null;
}

function extractFirstUrl(text) {
  const m = String(text || "").match(/https?:\/\/[^\s]+/);
  return m ? m[0] : null;
}

async function checkSharedText() {
  const plugin = getShareReceiver();
  if (!plugin) return;
  try {
    const { text } = await plugin.getPending();
    if (!text) return;
    onSharedText(text, extractFirstUrl(text));
  } catch (e) {
    console.warn("Share receive failed:", e);
  }
}

// YOUR code goes in here: `url` is the first link found in the shared text (or null)
async function onSharedText(rawText, url) {
  
 await playVideoFromSearchBar(url)
 NexaSearchValueHistory.add(url , isYouTubeUrl(url))

}

window.addEventListener("nexashare", async () => {
   await checkSharedText()
});      // share arrived while the app was open
window.addEventListener("load", async () => {
   await checkSharedText()
});           // app was opened by a share

  function handleBackButton() {
  const AppPlugin = window.Capacitor?.Plugins?.App;
  
if (internalTrace.activePage == "WATCH_VIDEO") {
closePage("WATCH_VIDEO")
Player.destroy()

return;
}
else if (internalTrace.activePage == "WATCH_SHORT") {
closePage("WATCH_SHORT")
ShortPlayer.destroy();
internalTrace.shortPlaylist = [];
activeShortUrl = null;
return;
}
else if (document.querySelector(".phone-layout").classList.contains("_phone-search--active")
&& !document.querySelector(".home-feed").classList.contains("_yt-searching")
&& !document.querySelector(".home-feed").classList.contains("_yt-not-url")) {

  phoneSearchUiTrigger(false)
  return;
}
else if (internalTrace.activePage == "SETTINGS") {
  
closePage("SETTINGS");
return;
}
else if (internalTrace.activePage.startsWith("SETTINGS>")) {
  let settingPageName = internalTrace.activePage.split(">");
  SetSettingSubPage(null , true)
  return;
}
else if (internalTrace.activePage == "HOME_SEARCH_RESULT") {
  
  let page = document.querySelector(".home-feed")
  page.classList.remove("_yt-search-result--active")
  page.classList.remove("_yt-searching")
  page.classList.remove("_yt-not-url")
    page.classList.remove("_yt-no-result")
    internalTrace.activePage = "HOME"
    return;
}
else if (internalTrace.activePage == "HOME_SEARCHING") {
  
  let page = document.querySelector(".home-feed")
  // say you cannot exit at this stage
  
  return;
}
else if (internalTrace.activePage == "HOME_NO_SEARCH_RESULT") {
  
  let page = document.querySelector(".home-feed")
  page.classList.remove("_yt-search-result--active")
  page.classList.remove("_yt-searching")
    page.classList.remove("_yt-no-result")
    page.classList.remove("_yt-not-url")
    internalTrace.activePage = "HOME"
    return;
}
else if (internalTrace.activePage == "HOME_INVALID_URL") {
  
  let page = document.querySelector(".home-feed")
  page.classList.remove("_yt-search-result--active")
  page.classList.remove("_yt-searching")
    page.classList.remove("_yt-no-result")
    page.classList.remove("_yt-not-url")
    internalTrace.activePage = "HOME"
    return;
}


  // 4) already on home -> leave the app
  AppPlugin?.exitApp();
}

if (isApp) {
  const AppPlugin = window.Capacitor?.Plugins?.App;
  if (AppPlugin) {
    AppPlugin.addListener("backButton", handleBackButton);
  } else {
    console.warn("@capacitor/app plugin not found");
  }
}

async function renderFeed(feed) {
  const SHORTS_EVERY = 3;          // a gallery after every 3 videos
  const SHORTS_PER_GALLERY = 2;

  let videos = feed.videos.filter(v => v.type === "VIDEO");
  let shorts = feed.videos.filter(v =>
    v.type === "SHORT" && v.title && v.title !== "(no title)" && v.thumbnail
  );
const vOk = await Promise.all(videos.map(v => isEmbeddable(v.url)));
const sOk = await Promise.all(shorts.map(s => isEmbeddable(s.url)));
videos = videos.filter((v, i) => vOk[i]);
shorts = shorts.filter((s, i) => sOk[i]);
  document.querySelectorAll("._phone-home-content-container").forEach(container => {
    const isDesktop = isFromLayout(layouts.desk, container);
    let s = 0;                     // next unused short

    videos.forEach((video, i) => {
      
      const el = UI_GenerateVideo(isDesktop, {
        url: video.url,
        thumbnail: video.thumbnail,
        title: video.title,
        channelImage: video.channelImage,
        channel: video.channel,
        duration: video.duration,
        likes: video.likes,
        views: video.views,
        isLive: video.isLive
      });
      if (!el) return;             // desktop layout returns nothing for now

      if (video.likes === "N/A") {
        loadLikes(video.id).then(likes => {
          const span = el.querySelector("._likes-value");
          if (span) span.textContent = likes;
        });
      }
      container.appendChild(el);

      // after every 3rd video, add a gallery of the NEXT unused shorts
      if ((i + 1) % SHORTS_EVERY === 0 && s < shorts.length) {
        const chunk = shorts.slice(s, s + SHORTS_PER_GALLERY);  // never contains undefined
        s += chunk.length;
        container.appendChild(UI_MakeShortInGallery(chunk, isDesktop));
      }
    });
  });

    internalTrace.homeFeedVideos = [...videos, ...shorts];   // only what was actually shown
}
async function renderSearchResultFeed(feed, type = "VIDEOS") {
  const SHORTS_PER_GALLERY = 2;   // shorts per row when showing shorts only
  const isShorts = type === "SHORTS";

  let videos = [];
  let shorts = [];

  if (isShorts) {
  // old NexaSearch returns shorts inside feed.videos, the newer one in feed.shorts
  shorts = (feed.shorts || feed.videos || []).filter(s =>
    s.type === "SHORT" && s.title && s.title !== "(no title)" && s.thumbnail
  );
    const sOk = await Promise.all(shorts.map(s => isEmbeddable(s.url)));
    shorts = shorts.filter((s, i) => sOk[i]);
  } else {
    videos = (feed.videos || []).filter(v => v.title && v.title !== "(no title)");
    const vOk = await Promise.all(videos.map(v => isEmbeddable(v.url)));
    videos = videos.filter((v, i) => vOk[i]);
  }

  
  document.querySelectorAll("._phone-search-yt-feed").forEach(container => {
    const isDesktop = isFromLayout(layouts.desk, container);
container.innerHTML = ""
    if (isShorts) {
      // shorts only: rows of SHORTS_PER_GALLERY
      for (let i = 0; i < shorts.length; i += SHORTS_PER_GALLERY) {
        const chunk = shorts.slice(i, i + SHORTS_PER_GALLERY);
        const gallery = UI_MakeShortInGallery(chunk, isDesktop);
        if (gallery) container.appendChild(gallery);
      }
      return;
    }

    // videos only
    videos.forEach(video => {
      const el = UI_GenerateVideo(isDesktop, {
        url: video.url,
        thumbnail: video.thumbnail,
        title: video.title,
        channelImage: video.channelImage,
        channel: video.channel,
        duration: video.duration,
        likes: video.likes,
        views: video.views,
        isLive: video.isLive
      });
      if (!el) return;             // desktop layout returns nothing for now

      if (video.likes === "N/A") {
        loadLikes(video.id).then(likes => {
          const span = el.querySelector("._likes-value");
          if (span) span.textContent = likes;
        });
      }
      container.appendChild(el);
    });
  });

  // keep click handlers working: they look items up in homeFeedVideos.
  // Merge instead of replacing so the home feed's items still work afterwards.
  const shown = [...videos, ...shorts];
  const shownIds = new Set(shown.map(v => v.id));
  internalTrace.homeFeedVideos = [
    ...shown,
    ...internalTrace.homeFeedVideos.filter(v => !shownIds.has(v.id))
  ];

  return shown.length;   // how many items were actually rendered
}
let timer;


function stopShortPlayer() {
  ShortPlayer.destroy();
}


let activeShortUrl = null;   // the short currently loaded in the player

function playShortFeed() {
  UI_SetPhonePageBtnActive(false , false , false)
  setPage("WATCH_SHORT");
  const shortFeed = internalTrace.shortPlaylist;
  if (!shortFeed.length) return;

  document.querySelectorAll(`._page[data-page="WATCH_SHORT"]`).forEach(shortPage => {
    const scroller = shortPage.querySelector("._shorts-scroll-container");
    let shorts = Array.from(shortPage.querySelectorAll("._short"));

    // not enough slots? clone the last one
    while (shorts.length < shortFeed.length) {
      const last = shorts[shorts.length - 1];
      const clone = last.cloneNode(true);
      const box = clone.querySelector(".short-player");
      if (box) box.innerHTML = "";
      last.after(clone);
      shorts.push(clone);
    }
    // too many slots? remove the extras
    shorts.slice(shortFeed.length).forEach(el => el.remove());
    shorts = shorts.slice(0, shortFeed.length);

    shorts.forEach((el, i) => {
      el.classList.remove("_short--visible");
      el.setAttribute("data-url", shortFeed[i].url);
      
    });
    shorts[0].classList.add("_short--visible");
    if (scroller) scroller.scrollTo({ top: 0, behavior: "instant" });
  });

  const first = getCurrentActiveDeviceElement()
    .querySelector(`._page[data-page="WATCH_SHORT"] ._short .short-player`);
  activeShortUrl = shortFeed[0].url;
  ShortPlayer.play(activeShortUrl, first, 0, { controls: true });
  
  loadDescription(activeShortUrl , "SHORT");
  document.querySelectorAll(`._page[data-page="WATCH_SHORT"]`)
  .forEach(shortPage => {
    shortPage.querySelector("._title").textContent = shortFeed[0].title
    shortPage.querySelectorAll("._views-value")
    .forEach(vv => {

      vv.textContent = shortFeed[0].views
    })
    shortPage.querySelectorAll("._likes-value")
    .forEach(vv => {

      vv.textContent = shortFeed[0].likes
    })
    
  })
}

document.addEventListener("scroll", (e) => {
  const container = e.target;
  if (!(container instanceof Element)) return;           // ignore window/document scroll
  if (!container.matches("._shorts-scroll-container")) return;

  clearTimeout(timer);
  timer = setTimeout(() => {
    const top = container.getBoundingClientRect().top;
    const shorts = Array.from(container.querySelectorAll("._short"));
    if (!shorts.length) return;

    const current = shorts.reduce((best, el) =>
      Math.abs(el.getBoundingClientRect().top - top) <
      Math.abs(best.getBoundingClientRect().top - top) ? el : best
    );

    shorts.forEach(s => s.classList.remove("_short--visible"));
    current.classList.add("_short--visible");
    const url = current.getAttribute("data-url");
    if (!url || url === activeShortUrl) return;      // already playing this one
    activeShortUrl = url;
    playNextShort(url, current.querySelector(".short-player"));
    

    console.log("active short:", current);
  }, 100);
}, true); // capture = true, because scroll events don't bubble
function playNextShort(currentShortUrl , placeToPlay) {

  let short = internalTrace.shortPlaylist.find(s => s.url == currentShortUrl);
  let currentShortIndex = internalTrace.shortPlaylist.indexOf(short);
if (currentShortIndex >= 0) {
  let shortData = internalTrace.shortPlaylist[currentShortIndex];
  if (shortData) {
    ShortPlayer.play(shortData.url , placeToPlay , 0 , {controls: true})
    loadDescription(shortData.url);
    document.querySelectorAll(`._page[data-page="WATCH_SHORT"]`)
  .forEach(shortPage => {

    let isFromPhone = isFromLayout(layouts.phone , shortPage)
    shortPage.querySelectorAll("._title").forEach(elem => elem.textContent = shortData.title) 
    shortPage.querySelectorAll("._views-value").forEach(elem => elem.textContent = shortData.views) 
    shortPage.querySelectorAll("._views-value").forEach(elem => elem.textContent = shortData.views) 
    shortPage.querySelectorAll("._likes-value").forEach(elem => elem.textContent = shortData.likes) 
    if (isFromPhone)
    shortPage.querySelectorAll("._description").forEach(elem => elem.setAttribute("data-value" , shortData.description)) 
  else 
    shortPage.querySelectorAll("._description").forEach(elem => elem.textContent = shortData.description) 
  })
  }

}

  
}


async function playVideoFromSearchBar(url) {
  let r = await getVideoData(url);
  if (r.ok) {
    
if (r.video.type == "VIDEO") {
  
Player.play(url);
loadDescription(url);
  setVideoWatchPage(true , {
    url: url,
    title: r.video.title,
    views: r.video.views,
    likes: r.video.likes,
    channelImage: r.video.channelImage,
    channelName: r.video.channel
    
    
  })
internalTrace.knownContents.push({
  url: url,
  title: r.video.title,
    views: r.video.views,
    likes: r.video.likes,
    channelImage: r.video.channelImage,
    channelName: r.video.channel
})
}
else if (r.video.type == "SHORT") {
  
  internalTrace.shortPlaylist = [r.video]
  
  playShortFeed()
  internalTrace.knownContents.push({
  url: url,
  title: r.video.title,
    views: r.video.views,
    likes: r.video.likes,
    channelImage: r.video.channelImage,
    channelName: r.video.channel
})
}

return true;
}


return false;
  
}

function extractVideoId(input) {
  input = String(input || "").trim();
  if (/^[\w-]{11}$/.test(input)) return input;
  const m = input.match(/(?:[?&]v=|youtu\.be\/|embed\/|shorts\/|live\/|\/v\/)([\w-]{11})/);
  return m ? m[1] : null;
}

async function isEmbeddable(urlOrId) {
  const id = extractVideoId(urlOrId);
  if (!id) return true;                       // can't read an ID: keep the video

  const key = "nexatube:embed:" + id;
  const cached = localStorage.getItem(key);
  if (cached !== null) return cached === "1";

  try {
    const res = await fetch(
      "https://www.youtube.com/oembed?format=json&url=" +
      encodeURIComponent("https://www.youtube.com/watch?v=" + id)
    );
    if (res.status === 401) {                 // embedding disabled by the owner
      localStorage.setItem(key, "0");
      return false;
    }
    if (res.status === 200) localStorage.setItem(key, "1");
    return true;                              // anything else: keep the video
  } catch (e) {
    return true;                              // network problem: keep the video
  }
}

function UI_GenerateSearchValueInSearchBar(isDesktop = true , isUrl = true , valueText) {
  if (isDesktop) {

    return
  }

  let btn = document.createElement("button");
  btn.className = "_home-search-input-search-btn"
  btn.setAttribute("data-type" , isUrl ? "URL" : "SUGGEST")
  btn.innerHTML = 
  `
  ${isUrl ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 576 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M419.5 96c-16.6 0-32.7 4.5-46.8 12.7-15.8-16-34.2-29.4-54.5-39.5 28.2-24 64.1-37.2 101.3-37.2 86.4 0 156.5 70 156.5 156.5 0 41.5-16.5 81.3-45.8 110.6l-71.1 71.1c-29.3 29.3-69.1 45.8-110.6 45.8-86.4 0-156.5-70-156.5-156.5 0-1.5 0-3 .1-4.5 .5-17.7 15.2-31.6 32.9-31.1s31.6 15.2 31.1 32.9c0 .9 0 1.8 0 2.6 0 51.1 41.4 92.5 92.5 92.5 24.5 0 48-9.7 65.4-27.1l71.1-71.1c17.3-17.3 27.1-40.9 27.1-65.4 0-51.1-41.4-92.5-92.5-92.5zM275.2 173.3c-1.9-.8-3.8-1.9-5.5-3.1-12.6-6.5-27-10.2-42.1-10.2-24.5 0-48 9.7-65.4 27.1L91.1 258.2c-17.3 17.3-27.1 40.9-27.1 65.4 0 51.1 41.4 92.5 92.5 92.5 16.5 0 32.6-4.4 46.7-12.6 15.8 16 34.2 29.4 54.6 39.5-28.2 23.9-64 37.2-101.3 37.2-86.4 0-156.5-70-156.5-156.5 0-41.5 16.5-81.3 45.8-110.6l71.1-71.1c29.3-29.3 69.1-45.8 110.6-45.8 86.6 0 156.5 70.6 156.5 156.9 0 1.3 0 2.6 0 3.9-.4 17.7-15.1 31.6-32.8 31.2s-31.6-15.1-31.2-32.8c0-.8 0-1.5 0-2.3 0-33.7-18-63.3-44.8-79.6z"/></svg>` 
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M416 208c0 45.9-14.9 88.3-40 122.7L502.6 457.4c12.5 12.5 12.5 32.8 0 45.3s-32.8 12.5-45.3 0L330.7 376C296.3 401.1 253.9 416 208 416 93.1 416 0 322.9 0 208S93.1 0 208 0 416 93.1 416 208zM208 112c-13.3 0-24 10.7-24 24l0 48-48 0c-13.3 0-24 10.7-24 24s10.7 24 24 24l48 0 0 48c0 13.3 10.7 24 24 24s24-10.7 24-24l0-48 48 0c13.3 0 24-10.7 24-24s-10.7-24-24-24l-48 0 0-48c0-13.3-10.7-24-24-24z"/></svg>`}
        <span class="_search-result-value">${valueText}</span>
  `
  return btn;
}
function phoneSearchUiTrigger(state) {
  if (state) {
    document.querySelector(".phone-layout")
    .classList.add("_phone-search--active")
   let history = NexaSearchValueHistory.getAll();
   if (history) {

    let container = document.querySelector(".phone-search-body")
    container.innerHTML = ""
    history.forEach(historyValue => {
      
     let button = UI_GenerateSearchValueInSearchBar(false , historyValue.type == "URL" ? true : false , 
      historyValue.value);
     container.appendChild(button)
    })
   }
    return;
  }
  document.querySelector(".phone-layout")
    .classList.remove("_phone-search--active")
  return;
}
async function getVideoData(urlOrId, options = {}) {
  const id = extractVideoId(urlOrId);
  if (!id) return { ok: false, source: "none", video: null, error: "Could not read a video ID from: " + urlOrId };

  // 1) already loaded? use it
  if (!options.refresh) {
    const loaded = [...internalTrace.homeFeedVideos, ...internalTrace.shortPlaylist].find(v => v.id === id);
    if (loaded) return { ok: true, source: "loaded", video: loaded };
  }

  // ---------- helpers ----------
  const txt = (x) => !x ? "" : (x.simpleText || (x.runs ? x.runs.map(r => r.text).join("") : ""));

  function decodeJsString(s) {
    const map = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" };
    return s.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([\s\S]))/g, (m, x, u, c) => {
      if (x) return String.fromCharCode(parseInt(x, 16));
      if (u) return String.fromCharCode(parseInt(u, 16));
      return c in map ? map[c] : c;
    });
  }

  // reads `ytInitialData = {...}` or `ytInitialPlayerResponse = {...}` out of the page
  function extractJsonVar(html, name) {
    let idx = html.indexOf(name);
    while (idx !== -1) {
      let p = idx + name.length;
      const m = html.slice(p, p + 30).match(/^["'\]]*\s*=\s*/);
      if (m) {
        p += m[0].length;
        const ch = html[p];
        if (ch === "{") {                                   // plain object
          let depth = 0, inStr = false, esc = false;
          for (let i = p; i < html.length; i++) {
            const c = html[i];
            if (inStr) {
              if (esc) esc = false;
              else if (c === "\\") esc = true;
              else if (c === '"') inStr = false;
            } else if (c === '"') inStr = true;
            else if (c === "{") depth++;
            else if (c === "}" && --depth === 0) {
              try { return JSON.parse(html.slice(p, i + 1)); } catch (e) {}
              break;
            }
          }
        } else if (ch === "'" || ch === '"') {              // quoted string with escapes
          let i = p + 1;
          while (i < html.length && html[i] !== ch) { if (html[i] === "\\") i++; i++; }
          try { return JSON.parse(decodeJsString(html.slice(p + 1, i))); } catch (e) {}
        }
      }
      idx = html.indexOf(name, idx + name.length);
    }
    return null;
  }

  function findKey(node, key) {
    if (!node || typeof node !== "object") return null;
    if (node[key]) return node[key];
    for (const k in node) {
      const r = findKey(node[k], key);
      if (r) return r;
    }
    return null;
  }

  function formatDuration(sec) {
    sec = Number(sec) || 0;
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const ss = String(s).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  }

  function formatViews(n, live) {
    if (n === undefined || n === null || n === "") return "N/A";
    const f = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(Number(n));
    return f + (live ? " watching" : " views");
  }

  // ---------- fetch + parse ----------
  try {
    const res = await fetch("https://www.youtube.com/watch?v=" + id, {
      credentials: "include",
      headers: {
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
        "Cookie": "SOCS=CAI; CONSENT=YES+cb"
      }
    });
    if (!res.ok) throw new Error("YouTube returned status " + res.status);
    const html = await res.text();

    const player = extractJsonVar(html, "ytInitialPlayerResponse");
    const details = player && player.videoDetails;
    if (!details) throw new Error("No video details found (private, removed or blocked?)");

    const initial = extractJsonVar(html, "ytInitialData");
    const ownerNode = initial && (findKey(initial, "videoOwnerRenderer") || findKey(initial, "slimOwnerRenderer"));
    const thumbs = ownerNode?.thumbnail?.thumbnails || ownerNode?.thumbnail?.sources || [];
    let channelImage = thumbs.length ? thumbs[thumbs.length - 1].url : "";
    if (channelImage.startsWith("//")) channelImage = "https:" + channelImage;
    if (!channelImage && initial) {
      const names = [];
      (function scan(n) {
        if (!n || typeof n !== "object") return;
        for (const k in n) { if (/owner/i.test(k) && !names.includes(k)) names.push(k); scan(n[k]); }
      })(initial);
      console.warn("No channel image found. Owner-related keys in this page:", names.join(", "));
    }

    let likes = "N/A";
    for (const p of [
      /"likeCountIfLiked":\{"content":"([^"]+)"/,
      /"likeCountIfIndifferent":\{"content":"([^"]+)"/,
      /"expandedLikeCountIfIndifferent":\{"content":"([^"]+)"/,
      /like this video along with ([\d,\.]+) other people/,
      /"likeCount":"(\d+)"/
    ]) {
      const m = html.match(p);
      if (m) { likes = m[1]; break; }
    }

    const isShort = /\/shorts\//.test(String(urlOrId));
    const isLive = !!details.isLive;

    const video = {
      type: isShort ? "SHORT" : "VIDEO",
      id,
      url: (isShort ? "https://www.youtube.com/shorts/" : "https://www.youtube.com/watch?v=") + id,
      title: details.title || "(no title)",
      channel: details.author || "",
      channelImage,
      thumbnail: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg",
      duration: isShort ? "N/A" : (isLive ? "LIVE" : formatDuration(details.lengthSeconds)),
      isLive: isShort ? false : isLive,
      views: formatViews(details.viewCount, isLive),
      likes
    };
    return { ok: true, source: "youtube", video };
  } catch (err) {
    return { ok: false, source: "youtube", video: null, error: (err && err.message) ? err.message : String(err) };
  }
}




function isYouTubeUrl(value) {
  if (typeof value !== "string") return false;

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return false; // plain text or not a full URL
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return false;

  const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
  const idPattern = /^[A-Za-z0-9_-]{11}$/; // YouTube video IDs are 11 chars

  // Share link: https://youtu.be/VIDEO_ID?si=xxxx
  if (host === "youtu.be") {
    return idPattern.test(url.pathname.slice(1));
  }

  if (host === "youtube.com" || host === "music.youtube.com") {
    // Normal video: https://www.youtube.com/watch?v=VIDEO_ID
    if (url.pathname === "/watch") {
      return idPattern.test(url.searchParams.get("v") || "");
    }

    // Shorts / live: https://www.youtube.com/shorts/VIDEO_ID
    const match = url.pathname.match(/^\/(shorts|live)\/([A-Za-z0-9_-]{11})$/);
    if (match) return true;

    // Playlist: https://www.youtube.com/playlist?list=PLxxxx
    if (url.pathname === "/playlist") {
      return !!url.searchParams.get("list");
    }
  }

  return false;
}





  window.addEventListener("load" , async () => {
  
  let activeDevice = getCurrentActiveDeviceElement();

  if (!Preference.downloads.preferedLocation) {
    Preference.downloads.preferedLocation = await loadDownloadFolder();
  }
  UI_SetDownloadPath(Preference.downloads.preferedLocation)
  
  let downloads = Preference.downloads.GetAll();
  let downloadContainers = document.querySelectorAll("._download-content-files-container");
  downloads.forEach(d => {
    
    downloadContainers.forEach(container => {
      let isDesktop = isFromLayout(layouts.desk , container);
      let uiElement = null;
      if (d.status == Preference.downloads._DownloadStaus.downloading) {

uiElement = UI_DownloadProgress(isDesktop , true , false , false , false , null , d.title , d.id , d.url);
container.appendChild(uiElement);
}
else if (d.status == Preference.downloads._DownloadStaus.critical)  {
  
  
  uiElement = UI_DownloadProgress(isDesktop , false , true , false , false , null , d.title , d.id , d.url);
  container.appendChild(uiElement);
}
else if (d.status == Preference.downloads._DownloadStaus.complete) {
  
  uiElement = UI_DownloadProgress(
    isDesktop , false , false , true , false , d.location , d.title , d.id,
  d.url);
  
        container.appendChild(uiElement);
      }
      else {
        // failed
        uiElement = UI_DownloadProgress(isDesktop , false , false , false , true , d.location , d.title , d.id , d.url);
        container.appendChild(uiElement);
      }
    })
  })
  if (activeDevice.getAttribute("data-layout") == "phone") {
    // phone is active
    document.querySelector(`._app-page-btn[data-page-name="HOME"]`).click();

     const feed = await getHomeFeed();
  if (feed.ok) {
   renderFeed(feed)
  } else {
    alert(feed.error)
    console.warn("Home feed failed:", feed.error);
  }
  }
  else if (activeDevice.getAttribute("data-layout") == "desktop") {
    // desktop is active
  }

})


function findKnownTitle(videoId) {
  if (!videoId) return '';
  const known = [...internalTrace.homeFeedVideos, ...internalTrace.shortPlaylist].find(v => v.id === videoId);
  if (known?.title) return known.title;

  // videos opened from the search bar or a share, stored in knownContents
  const opened = internalTrace.knownContents.find(c => extractVideoId(c.url) === videoId);
  return opened?.title || '';
}
// Returns the display path the user chose, or null if cancelled / failed
async function chooseDownloadFolder() {
  if (!NexaDownloader) return null;
  try {
    const res = await NexaDownloader.pickDownloadFolder();
    if (res.cancelled) return null;
    Preference.downloads.preferedLocation = res.displayPath + "/";
    return res.displayPath;            // e.g. "Movies/Nexa"
  } catch (e) {
    alert("Could not set folder: " + (e?.message || e));
    return null;
  }
}

// Returns the current folder (custom or the default), for showing at startup
async function loadDownloadFolder() {
  if (!NexaDownloader) return null;
  try {
    const res = await NexaDownloader.getDownloadFolder();
    const path = res.displayPath || "Download/Nexatube";
    Preference.downloads.preferedLocation = path + "/";
    return path;
  } catch (e) {
    return null;
  }
}

// one place that updates every preview element
function showDownloadLocation(path) {
  if (!path) return;
  document.querySelectorAll("._download-location-preview")   // <- your preview element's class
    .forEach(el => el.textContent = path);
}
// =====================================================================
// DOWNLOADER, PART 1: YOUR UI HOOKS (edit only this part)
// Each function below is called automatically at the right moment.
// Put your GUI code where it says "PUT YOUR UI CODE HERE".
// A UI error in one hook never breaks the download itself.
//
// Every download hook receives a `job` object:
//   job.id        unique id of this download (use it for cancelDownload(job.id))
//   job.videoId   YouTube video id (compare with extractVideoId(activeShortUrl) to know which short it is)
//   job.url       the url you passed to requestDownload()
//   job.type      'video' or 'audio'
//   job.progress  0 to 100
//   job.eta       seconds left (can be null)
//   job.fileName  file name (only filled when completed)
//   job.savedTo   e.g. "Download/Nexatube/xyz.mp4" (only filled when completed)
//   job.error     error text (only filled when failed)
// =====================================================================

// ---------- THE ENGINE (the part inside the phone app that does the downloading) ----------


// Cancel was pressed during "Putting in phone": it can't be stopped, it finishes in a moment
function onDownloadCancelRefused(job) {
  // e.g. toast "Almost done, can't cancel now"
}

// Shown once after the first download if notifications or battery settings are not allowed
function onBackgroundSetupNeeded(status) {
  // status.notificationsEnabled / status.batteryOptimizationIgnored
  // open your own dialog here. Its buttons can call:
  //   askNotificationPermission(), askBatteryExemption(), openDownloadAppSettings()
  
}

// Fires when the engine starts loading (app just opened, or a retry started).
// It can take a few seconds: it unpacks files and updates yt-dlp.
function onDownloaderLoading() {
  // PUT YOUR UI CODE HERE
  // e.g. show a small "Preparing downloader..." banner, or dim the download button
 // alert("Preparing downloader app")
}

// Fires once when the engine is ready. From now on downloads start instantly.
// info = text about the yt-dlp update (useful for debugging only)
function onDownloaderReady(info) {
  // PUT YOUR UI CODE HERE
  // e.g. hide the "Preparing downloader..." banner, enable the download button
 // alert("Downloaded app")
}

// Fires if the engine could not start (even after an automatic retry).
// error = reason text. The user can retry by calling retryDownloader() from a button.
function onDownloaderFailed(error) {
  // PUT YOUR UI CODE HERE
  // e.g. show "Downloads unavailable" with a Retry button that calls retryDownloader()
  
}

// ---------- ONE DOWNLOAD ----------

// The user tapped download, but the engine is still loading, so this download is waiting.
// It starts by itself when the engine is ready (you will then get onDownloadStarting).
function onDownloadQueued(job) {
  // PUT YOUR UI CODE HERE
  // e.g. button text "Waiting for downloader...", show a Cancel option (cancelDownload(job.id))
  let data = {..._ImpNotificationMessageData};
  data.duration = 3000;
  data.state = true;
  data.messageText = "Download will auttomatically start in sometime"
  data.success = true
  UI_SetNotification(data);

}

// The download has actually begun (progress is 0 here).
function onDownloadStarting(job) {
  // PUT YOUR UI CODE HERE
  // e.g. button text "Starting...", show the progress bar at 0%
  
  if (job.restored !== true) {
    
    

      let data = {..._ImpNotificationMessageData};
      data.duration = 1500;
      data.state = true;
      data.messageText = "Downloading has started you can track progress in Settings > Downloads"
      data.success = true
      UI_SetNotification(data);
    
    
  }
  
    document.querySelectorAll("._download-content-files-container")
    .forEach(container => {
      let isDesktop = isFromLayout(layouts.desk , container);
      let uiElement = UI_DownloadProgress(isDesktop , true , false , false , false , null , job.title , job.guid , job.url);
      
      
      container.appendChild(uiElement)
    })
  Preference.downloads.Set(guid , job.title , job.savedTo , 
    Preference.downloads._DownloadStaus.downloading , job.url);
  
}


// Fires every time the percent changes (not more often than that).
function onDownloadProgress(job) {
  // PUT YOUR UI CODE HERE
  // e.g. progress bar width = job.progress + "%", text "Downloading " + job.progress + "%"
  // TIP: the user may have scrolled to another short. Only touch the button if
  //      job.videoId === extractVideoId(activeShortUrl)
 let guid = job.guid;
 

  document.querySelectorAll(`._download-content-files-container *[data-guid="${CSS.escape(guid)}"]`)
  .forEach(download => {
    
    if (!download.classList.contains("_download-downloading") && 
    !download.classList.contains("_download-critical")) {
download.classList.add("_download-downloading")
download.classList.remove("_download-critical" , "_download-complete")
    }
    
    download.style.setProperty("--percentage" , job.progress)
  })
}

// Progress reached 100% but the file is still being merged and saved (a few seconds).
// Fires once, between onDownloadProgress(100) and onDownloadCompleted.
function onDownloadFinishing(job) {
  // PUT YOUR UI CODE HERE
  // e.g. text "Finishing...", make the bar pulse
   let guid = job.guid;
 

  document.querySelectorAll(`._download-content-files-container *[data-guid="${CSS.escape(guid)}"]`)
  .forEach(download => {
    if (!download.classList.contains("_download-critical")) {
download.classList.add("_download-critical")
    }
    download.classList.remove("_download-downloading" , "_download-complete")
    
  })
  Preference.downloads.Set(guid , job.title , job.savedTo , 
    Preference.downloads._DownloadStaus.critical, job.url);
  
}

// The file is saved in Downloads/Nexatube. job.fileName and job.savedTo are filled.
function onDownloadCompleted(job) {
  
  // PUT YOUR UI CODE HERE
  // e.g. text "Saved", green check icon, a toast "Saved to Downloads"
   let guid = job.guid;
 

  let savedLocation = job.savedTo;
  document.querySelectorAll(`._download-content-files-container *[data-guid="${CSS.escape(guid)}"]`)
  .forEach(download => {
    if (!download.classList.contains("_download-complete")) {
download.classList.add("_download-complete")
download.querySelector("._state-text").textContent = savedLocation;

    }
    download.classList.remove("_download-downloading" , "_download-critical")
  })
  Preference.downloads.Set(guid , job.title , job.savedTo, 
    Preference.downloads._DownloadStaus.complete, job.url);
  
  
}

// The download failed. job.error has the reason.
// To let the user try again, call requestDownload(job.url) from your button.
function onDownloadFailed(job) {
  // PUT YOUR UI CODE HERE
  // e.g. red state, text "Failed. Tap to retry", toast with job.error
     let guid = job.guid;
 

  Preference.downloads.Set(guid , job.title , job.savedTo , 
    Preference.downloads._DownloadStaus.fail, job.url);
  
  const err = String(job.error || "").toLowerCase();

  const isRateLimited =
    err.includes("429") ||
    err.includes("too many requests");

  const isBotCheck =
    err.includes("confirm you") ||
    err.includes("not a bot");

  if (isRateLimited || isBotCheck) {
    alert("Failed to download video or short please try again in 30 minutes")
  }
}

// The user cancelled it (by calling cancelDownload(job.id)).
function onDownloadCancelled(job) {
  // PUT YOUR UI CODE HERE
  // e.g. reset the button back to "Download", hide the progress bar
  Preference.downloads.RemoveById(job.guid)
  document.querySelectorAll(`._download-content-files-container *[data-guid="${CSS.escape(job.guid)}"]`)
  .forEach(download => download.remove());
  
  
}

// =====================================================================

// =====================================================================
// DOWNLOADER, PART 2: ENGINE (you shouldn't need to edit below this line)
// =====================================================================
// Functions you can CALL from your UI:
//   requestDownload(url, {title, type:'video'|'audio', height:720})  -> returns the job id
//   cancelDownload(jobId)
//   retryDownloader()
//   getJobForVideo(videoId) / getJobForUrl(url)   -> latest job or null
//   isDownloaderReady()
//   removeDownload(jobId)
//   getDownloadBackgroundStatus() -> { sdk, notificationsEnabled, batteryOptimizationIgnored }
//   askNotificationPermission() / askBatteryExemption() / openDownloadAppSettings()
//
// Downloads now run inside an Android service, so they keep going when the app is
// minimized or closed with the back button. When the app comes back, it asks the phone
// what happened and calls your hooks for anything it missed (job.restored === true).

const NexaDownloader =
  window.Capacitor?.Plugins?.NexaDownloader ||
  window.Capacitor?.registerPlugin?.('NexaDownloader');

const DL = {
  state: 'loading',   // yt-dlp engine: 'loading' | 'ready' | 'failed'
  info: '',
  error: '',
  jobs: new Map(),    // job.id -> job
  counter: 0,
  retried: false
};

// calls your hook, and never lets a UI bug break the downloader
function callHook(fn, ...args) {
  try { fn(...args); } catch (e) { console.warn('UI hook error in ' + (fn && fn.name) + ':', e); }
}

function isDownloaderReady() { return DL.state === 'ready'; }
function getJobForVideo(videoId) {
  if (!videoId) return null;
  const all = [...DL.jobs.values()].filter((j) => j.videoId === videoId);
  return all.length ? { ...all[all.length - 1] } : null;
}
function getJobForUrl(url) { return getJobForVideo(extractVideoId(url)); }
function removeDownload(id) { DL.jobs.delete(id); }

// ---------------------------------------------------------------- engine state
function setDownloaderState(state, info, error) {
  const changed = DL.state !== state;
  DL.state = state;
  if (info !== undefined) DL.info = info || '';
  DL.error = error || '';

  if (state === 'ready') {
    if (changed) callHook(onDownloaderReady, DL.info);
  } else if (state === 'failed') {
    if (!DL.retried && NexaDownloader) {      // first failure: retry quietly, the UI stays on "loading"
      DL.retried = true;
      DL.state = 'loading';
      NexaDownloader.retryInit();
      return;
    }
    if (changed) callHook(onDownloaderFailed, DL.error);
  } else if (state === 'loading') {
    if (changed) callHook(onDownloaderLoading);
  }
}

function retryDownloader() {
  if (!NexaDownloader) return;
  DL.retried = false;
  DL.error = '';
  setDownloaderState('loading');
  NexaDownloader.retryInit();
}

// ------------------------------------------------------- phone -> JS (state sync)
function ackNative(id) {
  if (NexaDownloader) NexaDownloader.ackJobs({ ids: [id] }).catch(function () {});
}

function newJobFromNative(nj) {
  return {
    id: nj.id,
    videoId: extractVideoId(nj.url),
    url: nj.url,
    type: nj.type || 'video',
    height: nj.height || 720,
    status: 'waiting',
    progress: 0,
    eta: null,
    finishing: false,
    fileName: '',
    savedTo: '',
    error: '',
    title: nj.title || '',
    guid: nj.guid || generateGuid(),
    restored: true
  };
}

// nj = a download record from the phone. restored = true when found after the app was away.
function applyNativeJob(nj, restored) {
  if (!nj || !nj.id) return;
  let job = DL.jobs.get(nj.id);
  if (!job) {
    job = newJobFromNative(nj);
    DL.jobs.set(job.id, job);
  }
  if (job.status === 'cancelled') { ackNative(job.id); return; }   // we already handled it

  job.restored = !!restored;
  const s = nj.status;
  if (s === 'queued') return;

  // make sure your UI saw "starting" before anything later (creates the card)
  if ((s === 'downloading' || s === 'critical' || s === 'completed') && job.status === 'waiting') {
    job.status = 'downloading';
    job.progress = 0;
    callHook(onDownloadStarting, { ...job });
  }

  if (s === 'critical') {
    if (!job.finishing) { job.finishing = true; callHook(onDownloadFinishing, { ...job }); }
    return;
  }
  if (s === 'completed') {
    if (job.status !== 'done') {
      job.status = 'done';
      job.progress = 100;
      job.fileName = nj.fileName || '';
      job.savedTo = nj.savedTo || '';
      callHook(onDownloadCompleted, { ...job });
    }
    ackNative(job.id);
    return;
  }
  if (s === 'failed' || s === 'interrupted') {
    if (job.status !== 'failed') {
      job.status = 'failed';
      job.error = nj.error || (s === 'interrupted'
        ? 'The download was interrupted because the app was closed' : 'Download failed');
      callHook(onDownloadFailed, { ...job });
    }
    ackNative(job.id);
    return;
  }
  if (s === 'cancelled') {
    job.status = 'cancelled';
    callHook(onDownloadCancelled, { ...job });
    ackNative(job.id);
  }
}

let dlSyncing = false;
async function syncDownloadsFromNative() {
  if (!NexaDownloader || dlSyncing) return;
  dlSyncing = true;
  try {
    const res = await NexaDownloader.getJobs();
    (res.jobs || []).forEach((nj) => applyNativeJob(nj, true));
  } catch (e) {
    console.warn('Download sync failed:', e);
  }
  dlSyncing = false;
}

async function initDownloader() {
  callHook(onDownloaderLoading);
  if (!NexaDownloader) {
    DL.retried = true;
    setDownloaderState('failed', '', 'Downloads only work inside the phone app');
    return;
  }
  try {
    await NexaDownloader.addListener('downloaderState', (e) => setDownloaderState(e.state, e.info, e.error));

    await NexaDownloader.addListener('downloadProgress', (p) => {
      const job = DL.jobs.get(p.id);
      if (!job || job.status !== 'downloading') return;
      const pct = Math.floor(Math.max(job.progress, p.progress || 0));   // never goes backwards
      job.eta = p.eta;
      if (pct !== job.progress) {
        job.progress = pct;
        job.restored = false;
        callHook(onDownloadProgress, { ...job });
      }
    });

    await NexaDownloader.addListener('downloadJob', (nj) => applyNativeJob(nj, false));

    const { state, info, error } = await NexaDownloader.getState();
    setDownloaderState(state, info, error);
    await syncDownloadsFromNative();     // catch up with whatever happened while the app was away

    // every time the app comes back to the screen, catch up again
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncDownloadsFromNative();
    });
    const AppPlugin = window.Capacitor?.Plugins?.App;
    if (AppPlugin) {
      AppPlugin.addListener('appStateChange', (st) => { if (st && st.isActive) syncDownloadsFromNative(); });
    }
  } catch (err) {
    DL.retried = true;
    setDownloaderState('failed', '', err?.message || JSON.stringify(err));
  }
}

// ------------------------------------------------------------- JS -> phone
function failJob(job, message) {
  job.status = 'failed';
  job.error = message;
  job.restored = false;
  callHook(onDownloadFailed, { ...job });
}

function requestDownload(url, opts = {}) {
  const videoId = extractVideoId(url);
  
  const job = {
    id: 'dl' + Date.now() + (DL.counter++),
    videoId,
    url,
    type: opts.type || 'video',
    height: opts.height || 720,
    status: 'waiting',     // waiting | downloading | done | failed | cancelled
    progress: 0,
    eta: null,
    finishing: false,      // true during "Putting in phone"
    fileName: '',
    savedTo: '',
    error: '',
    title: opts.title || findKnownTitle(videoId) || '',
    guid: generateGuid(),
    restored: false
  };
  DL.jobs.set(job.id, job);

  if (!NexaDownloader) { failJob(job, 'Downloads only work inside the phone app'); return job.id; }
  startNativeDownload(job);
  return job.id;
}

async function startNativeDownload(job) {
  try {
    await askSetupOnce();                       // only the very first download asks for permissions
    if (job.status === 'cancelled') return;     // cancelled while the permission popup was open
    const res = await NexaDownloader.download({
      id: job.id, guid: job.guid, url: job.url, title: job.title, type: job.type, height: job.height
    });
    if (job.status === 'cancelled') return;
    if (res.waiting) callHook(onDownloadQueued, { ...job });   // engine still loading or another download running
  } catch (err) {
    failJob(job, err?.message || JSON.stringify(err));
  }
}
function getJobByGuid(guid) {
  return [...DL.jobs.values()].find(j => j.guid === guid) || null;
}
async function cancelDownload(id) {
  const job = DL.jobs.get(id);
  if (!job) return;
  if (job.status !== 'waiting' && job.status !== 'downloading') return;

  let result = 'none';
  try { result = (await NexaDownloader.cancel({ id })).result; } catch (e) {}

  if (result === 'too_late') {             // it is "Putting in phone": let it finish
    if (typeof onDownloadCancelRefused === 'function') callHook(onDownloadCancelRefused, { ...job });
    return;
  }
  if (result === 'finished') return;       // it just finished; the normal update is on its way
  job.status = 'cancelled';
  job.restored = false;
  callHook(onDownloadCancelled, { ...job });
}

// ------------------------------------------------ one-time permission setup
async function askSetupOnce() {
  if (!NexaDownloader) return;
  if (localStorage.getItem('nexa:setup-asked') === '1') return;
  localStorage.setItem('nexa:setup-asked', '1');
  try {
    let status = await NexaDownloader.getBackgroundStatus();
    if (!status.notificationsEnabled) await NexaDownloader.requestNotificationPermission();
    status = await NexaDownloader.getBackgroundStatus();
    if ((!status.notificationsEnabled || !status.batteryOptimizationIgnored)
        && typeof onBackgroundSetupNeeded === 'function') {
      callHook(onBackgroundSetupNeeded, status);   // optional hook: show your own guidance screen
    }
  } catch (e) { console.warn('Setup check failed:', e); }
}

async function getDownloadBackgroundStatus() { return NexaDownloader ? NexaDownloader.getBackgroundStatus() : null; }
function askNotificationPermission() { return NexaDownloader ? NexaDownloader.requestNotificationPermission() : null; }
function askBatteryExemption() { return NexaDownloader ? NexaDownloader.requestIgnoreBatteryOptimizations() : null; }
function openDownloadAppSettings() { return NexaDownloader ? NexaDownloader.openAppSettings() : null; }

if (isApp) initDownloader();

//-------------------------------------------

function UI_SetNotification(data) {
  if (data.type == "IMP-MESSAGE")  {
    if (data.state) {

      document.body.classList.add("_imp-message-notification--active");
      
      document.querySelectorAll("._imp-message-notification")
      .forEach(noti => {
        noti.setAttribute("data-state" , data.success ? "pass" : "fail")
        noti.style.setProperty("--duration" , `${data.duration}ms`)
        noti.querySelector("._message-text").textContent = data.messageText;
      })
      setTimeout(() => {
        
        
        document.body.classList.add("_imp-message-notification--fading");
        setTimeout(() => {
          
          document.body.classList.remove("_imp-message-notification--active" , "_imp-message-notification--fading")
        }, 400)
      }, data.duration + 400) 
      return;
    }
    
    
    return
  }
  
}



if (isApp)
  setBarColor("#06132e")


function SetSettingSubPage(pageName , none = false) {
  if (none) {
document.querySelectorAll(`._page[data-page="SETTINGS"] ._sub-setting-page`)
.forEach(page => {
    let parent = page.closest("._page");
    parent.classList.remove("_sub-setting-is-page--active")
    page.classList.remove("_sub-setting-page--active")
  
})    
if (internalTrace.activePage.startsWith("SETTINGS>")) {
  internalTrace.activePage = "SETTINGS";
}
return;
  }
  let foundAny = false;
document.querySelectorAll(`._page[data-page="SETTINGS"] ._sub-setting-page`)
.forEach(page => {
  
  if (page.getAttribute("data-setting-page") == pageName) {
    
    let parent = page.closest("._page");
    if (!parent.classList.contains("_sub-setting-is-page--active")) {

      parent.classList.add("_sub-setting-is-page--active")
      
    }
    if (!page.classList.contains("_sub-setting-page--active")) {

      page.classList.add("_sub-setting-page--active")
      
    }
    foundAny = true;
  }
  else {
    page.classList.remove("_sub-setting-page--active")
  }
})

if (!foundAny) {

  document.querySelectorAll(`._page[data-page="SETTINGS"]`)
.forEach(ele => {
  ele.classList.remove("_sub-setting-is-page--active")
})
}
else {
  if (internalTrace.activePage == "SETTINGS") {
    internalTrace.activePage = "SETTINGS>" + pageName;
  }
}
}


 
 
 function UI_DownloadProgress(isDesktop = true , 
  downloading = true ,
   critical = false ,
    complete = false ,
    fail = false , completeLocation = null , title = "" , guid , url = null)
 {
    
    if (isDesktop) {

      // return desktop to download element
      return; 
    }
    let download = document.createElement("section");
    download.className = "phone-download-showcase _download-content-file";
    download.setAttribute("data-guid" , guid)
    if (url)
      download.setAttribute("data-content-url" , url)
    
    
    if (downloading) {
      
      download.classList.add("_download-downloading"); 
      download.style.setProperty("--percentage" , 0);
    }
    else if (critical) {
      download.classList.add("_download-critical"); 
      download.style.setProperty("--percentage" , 0);

    }
    else if (complete && completeLocation) {
      
      download.classList.add("_download-complete"); 
      
      
    }
    else if (fail) {
      download.classList.add("_download-fail"); 
      
    }

    download.innerHTML = `
    <section class="pds-head">
<section class="percentage-circle">
  <span class="label"></span>
  <section class="complete-icon">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 448 512"><!--!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc.--><path d="M434.8 70.1c14.3 10.4 17.5 30.4 7.1 44.7l-256 352c-5.5 7.6-14 12.3-23.4 13.1s-18.5-2.7-25.1-9.3l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0l101.5 101.5 234-321.7c10.4-14.3 30.4-17.5 44.7-7.1z"/></svg>
  </section>
</section>
<h1 class="_string-viewer" data-title="Downloading content title" data-value="${title}">
  ${title}
</h1>
  </section>
  <section class="body">
    <section class="status">
      <h1 class="_state-text">${complete ? completeLocation : ""}</h1>
    </section>
    <main>
      <button class="_stop _download-cancel">Cancel</button>
      <button class="_retry-download">Retry</button>
    </main>
  </section>

    `

    return download;
  }
  function generateGuid() {
  // Use the best random source available: crypto (modern), msCrypto (IE11), else Math.random
  var cryptoObj = (typeof window !== "undefined") && (window.crypto || window.msCrypto);
  var bytes = new Array(16);
  var i;

  if (cryptoObj && typeof cryptoObj.getRandomValues === "function" && typeof Uint8Array !== "undefined") {
    var arr = new Uint8Array(16);
    cryptoObj.getRandomValues(arr);
    for (i = 0; i < 16; i++) bytes[i] = arr[i];
  } else {
    for (i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }

  // Set the version (4) and variant bits so it is a valid v4 GUID
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  var hex = [];
  for (i = 0; i < 16; i++) {
    hex.push((bytes[i] + 0x100).toString(16).substring(1));
  }

  return hex[0] + hex[1] + hex[2] + hex[3] + "-" +
         hex[4] + hex[5] + "-" +
         hex[6] + hex[7] + "-" +
         hex[8] + hex[9] + "-" +
         hex[10] + hex[11] + hex[12] + hex[13] + hex[14] + hex[15];
}

// Example: generateGuid() -> "3f2b8c1e-9a4d-4e7b-8c21-5d6f0a1b2c3d"





function UI_SetDownloadItemSearching() {
  document.querySelectorAll(`._sub-setting-page[data-setting-page="DOWNLOADS"]`)
  .forEach(page => {
    if (!page.classList.contains("_content-download-searching--active")) {
      page.classList.add("_content-download-searching--active")
    }
    page.classList.remove("_content-download-result--active")
    page.classList.remove("_content-download-no-content--active")
  })
}
function UI_SetDownloadNoItemsFound() {
  document.querySelectorAll(`._sub-setting-page[data-setting-page="DOWNLOADS"]`)
  .forEach(page => {
    if (!page.classList.contains("_content-download-no-content--active")) {
      page.classList.add("_content-download-no-content--active")
    }
    page.classList.remove("_content-download-result--active")
    page.classList.remove("_content-download-searching--active")
  })
}
function UI_SetDownloadItemSearchResult(elements = []) {
  if (elements.length < 1) {
   UI_SetDownloadNoItemsFound(); 
   return;
  }
    document.querySelectorAll(`._sub-setting-page[data-setting-page="DOWNLOADS"]`)
    .forEach(page => {
      page.classList.add("_content-download-result--active")
      page.classList.remove("_content-download-searching--active")
      page.classList.remove("_content-download-no-content--active")
      let container = page.querySelector(".content-download-search-result");
      container.innerHTML = ""
      elements.forEach(ele => container.appendChild(ele));
      
    })
}
function UI_SetDefaultDownloadPage() {
  
    document.querySelectorAll(`._sub-setting-page[data-setting-page="DOWNLOADS"]`)
    .forEach(page => {
      page.classList.remove("_content-download-result--active")
      page.classList.remove("_content-download-searching--active")
      page.classList.remove("_content-download-no-content--active")
      let container = page.querySelector(".content-download-search-result");
      container.innerHTML = ""
      
    })
}

/**
 * Standalone YouTube search. Returns data only (no UI). Never throws.
 * Does not use or modify Youtube_API / API_SearchVideoFromYoutube.
 *
 * @param {string} searchValue
 * @param {"VIDEOS"|"SHORTS"} type
 * @param {{count?: number}} [options]
 * @returns {Promise<{ok: boolean, type: string, videos: Array, error?: string}>}
 */
async function NexaSearch(searchValue, type = "VIDEOS", options = {}) {
  const COUNT = options.count || 20;
  const IS_SHORTS = type === "SHORTS";

  const FETCH_OPTIONS = {
    credentials: "include",
    headers: {
      "Accept-Language": "en-US,en;q=0.9",
      "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
      "Cookie": "SOCS=CAI; CONSENT=YES+cb"
    }
  };
  const VIDEO_KEYS = ["videoRenderer", "compactVideoRenderer", "videoWithContextRenderer"];

  // ---------- helpers ----------
  const txt = (x) => !x ? "" : (x.simpleText || (x.runs ? x.runs.map((r) => r.text).join("") : ""));

  function decodeEscapes(s) {
    const map = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" };
    return s.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([\s\S]))/g, (m, x, u, c) => {
      if (x) return String.fromCharCode(parseInt(x, 16));
      if (u) return String.fromCharCode(parseInt(u, 16));
      return c in map ? map[c] : c;
    });
  }

  function extractInitialData(html) {
    let idx = 0;
    while ((idx = html.indexOf("ytInitialData", idx)) !== -1) {
      idx += "ytInitialData".length;
      const head = html.slice(idx, idx + 30);

      const q = head.match(/^["'\]]*\s*=\s*(['"])/);
      if (q) {
        const quote = q[1];
        const start = idx + q[0].length;
        let p = start;
        while (p < html.length && html[p] !== quote) {
          if (html[p] === "\\") p++;
          p++;
        }
        try { return JSON.parse(decodeEscapes(html.slice(start, p))); }
        catch (e) { continue; }
      }

      const m = head.match(/^["'\]]*\s*=\s*\{/);
      if (m) {
        const start = idx + m[0].length - 1;
        let depth = 0, inStr = false, esc = false;
        for (let p = start; p < html.length; p++) {
          const c = html[p];
          if (inStr) {
            if (esc) esc = false;
            else if (c === "\\") esc = true;
            else if (c === '"') inStr = false;
          } else if (c === '"') inStr = true;
          else if (c === "{") depth++;
          else if (c === "}") {
            depth--;
            if (depth === 0) {
              try { return JSON.parse(html.slice(start, p + 1)); }
              catch (e) { break; }
            }
          }
        }
      }
    }
    return null;
  }

  function isShortRenderer(v) {
    const url = v.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || "";
    if (url.startsWith("/shorts/")) return true;
    return (v.thumbnailOverlays || []).some((o) => o.thumbnailOverlayTimeStatusRenderer?.style === "SHORTS");
  }

  function isLiveVideo(v) {
    const badges = v.badges || [];
    if (badges.some((b) => b.metadataBadgeRenderer?.style === "BADGE_STYLE_TYPE_LIVE_NOW")) return true;
    const overlays = v.thumbnailOverlays || [];
    if (overlays.some((o) => o.thumbnailOverlayTimeStatusRenderer?.style === "LIVE")) return true;
    return /BADGE_STYLE_TYPE_LIVE_NOW|"style":"LIVE"/.test(JSON.stringify(v));
  }

  function getShortId(s) {
    if (s.videoId) return s.videoId;
    const tap = s.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId;
    if (tap) return tap;
    const m = String(s.entityId || "").match(/shorts-shelf-item-([\w-]{11})/);
    if (m) return m[1];
    const any = JSON.stringify(s).match(/"videoId":"([\w-]{11})"/);
    return any ? any[1] : null;
  }

  function getChannelImage(v) {
    const sets = [
      v.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails,
      v.channelThumbnail?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails,
      v.channelThumbnail?.thumbnails
    ];
    for (const list of sets) {
      if (Array.isArray(list) && list.length > 0) {
        let url = list[list.length - 1].url || "";
        if (url.startsWith("//")) url = "https:" + url;
        if (url) return url;
      }
    }
    return "";
  }

  function collectContent(node, out) {
    if (!node || typeof node !== "object") return;
    for (const k of VIDEO_KEYS) {
      const v = node[k];
      if (v && v.videoId) out.push({ kind: isShortRenderer(v) ? "short" : "video", data: v });
    }
    if (node.reelItemRenderer && node.reelItemRenderer.videoId) out.push({ kind: "short", data: node.reelItemRenderer });
    if (node.shortsLockupViewModel) out.push({ kind: "short", data: node.shortsLockupViewModel });
    for (const key in node) collectContent(node[key], out);
  }

  function toContent(e) {
    const s = e.data;
    if (e.kind === "short") {
      const thumbs = s.thumbnail?.thumbnails || s.thumbnail?.sources || [];
      let thumb = thumbs.length ? thumbs[thumbs.length - 1].url : "";
      if (thumb.startsWith("//")) thumb = "https:" + thumb;
      return {
        type: "SHORT",
        id: e.id,
        url: "https://www.youtube.com/shorts/" + e.id,
        title: txt(s.headline) || txt(s.title) || s.overlayMetadata?.primaryText?.content || "(no title)",
        channel: txt(s.ownerText) || txt(s.shortBylineText) || "",
        channelImage: getChannelImage(s),
        thumbnail: thumb || "https://i.ytimg.com/vi/" + e.id + "/hqdefault.jpg",
        duration: "N/A",
        isLive: false,
        views: txt(s.viewCountText) || txt(s.shortViewCountText) || s.overlayMetadata?.secondaryText?.content || "N/A",
        likes: "N/A"
      };
    }
    const live = isLiveVideo(s);
    return {
      type: "VIDEO",
      id: s.videoId,
      url: "https://www.youtube.com/watch?v=" + s.videoId,
      title: txt(s.title) || txt(s.headline) || "(no title)",
      channel: txt(s.ownerText) || txt(s.shortBylineText) || "",
      channelImage: getChannelImage(s),
      thumbnail: "https://i.ytimg.com/vi/" + s.videoId + "/hqdefault.jpg",
      duration: live ? "LIVE" : (txt(s.lengthText) || "N/A"),
      isLive: live,
      views: txt(s.viewCountText) || txt(s.shortViewCountText) || "N/A",
      likes: "N/A"
    };
  }

  // fetch one results page and return the wanted kind only
  async function fetchPage(query) {
    const res = await fetch(
      "https://www.youtube.com/results?search_query=" + encodeURIComponent(query),
      FETCH_OPTIONS
    );
    if (!res.ok) throw new Error("YouTube returned status " + res.status);
    const html = await res.text();

    const data = extractInitialData(html);
    if (!data) throw new Error("No results data found in the page.");

    const entries = [];
    collectContent(data, entries);

    const wantedKind = IS_SHORTS ? "short" : "video";
    const out = [];
    for (const e of entries) {
      if (e.kind !== wantedKind) continue;
      const id = e.kind === "short" ? getShortId(e.data) : e.data.videoId;
      if (!id) continue;
      e.id = id;
      const item = toContent(e);
      if (!item.title || item.title === "(no title)") continue;
      if (IS_SHORTS && !item.thumbnail) continue;
      out.push(item);
    }
    return out;
  }

  // ---------- main ----------
  try {
    const base = String(searchValue || "").trim();
    if (!base) return { ok: false, type, videos: [], error: "Search value is empty." };

    // shorts: several query variations to get more results, since one page holds few shorts
    const queries = IS_SHORTS ? [base + " #shorts", base + " shorts", base] : [base];

    const seen = new Set();
    const videos = [];
    let lastError = "";

    for (const q of queries) {
      if (videos.length >= COUNT) break;
      try {
        const items = await fetchPage(q);
        for (const item of items) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          videos.push(item);
          if (videos.length >= COUNT) break;
        }
      } catch (e) {
        lastError = e?.message || String(e);
      }
    }

    if (videos.length === 0) {
      return {
        ok: false, type, videos: [],
        error: lastError || ("No " + (IS_SHORTS ? "shorts" : "videos") + " found.")
      };
    }
    return { ok: true, type, videos };
  } catch (err) {
    return { ok: false, type, videos: [], error: err?.message || String(err) };
  }
}
function setSearchStatusOfPhoneSearch(loading = false , noResult = false , defaultState = false , resultLoaded = false , isNotUrl = false) {
  if (loading) {
    let page = document.querySelector(".home-feed");
    page.classList.remove("_yt-not-url")
    let phonePage = document.querySelector(".phone-layout")
    if (!phonePage.classList.contains("_phone-search--active"))
      phonePage.classList.add("_phone-search--active")
    
    page.classList.remove("_yt-no-result")
    page.classList.add("_yt-searching")
    page.classList.remove("_yt-search-result--active")
    internalTrace.activePage = "HOME_SEARCHING"
    return;
  }
  if (noResult) {
    let page = document.querySelector(".home-feed");
    let phonePage = document.querySelector(".phone-layout")
    if (!phonePage.classList.contains("_phone-search--active"))
      phonePage.classList.add("_phone-search--active")
    page.classList.remove("_yt-searching")
    page.classList.remove("_yt-not-url")
    page.classList.remove("_yt-search-result--active")
    page.classList.add("_yt-no-result")
    internalTrace.activePage = "HOME_NO_SEARCH_RESULT"
    return;
  }
  if (defaultState) {
    let page = document.querySelector(".home-feed");
    let phonePage = document.querySelector(".phone-layout")
    if (!phonePage.classList.contains("_phone-search--active"))
      phonePage.classList.add("_phone-search--active")
    page.classList.remove("_yt-searching")
    page.classList.remove("_yt-search-result--active")
    page.classList.remove("_yt-no-result")
    page.classList.remove("_yt-not-url")
    return;
  }
  
  if (resultLoaded) {
    let page = document.querySelector(".home-feed");

    page.classList.remove("_yt-searching")
    page.classList.remove("_yt-no-result")
    page.classList.remove("_yt-not-url")
 document.querySelector(".phone-layout")
    .classList.remove("_phone-search--active")
    page.classList.add("_yt-search-result--active")
    internalTrace.activePage = "HOME_SEARCH_RESULT"
    return;
  }
  else if (isNotUrl) {
 let page = document.querySelector(".home-feed");
    let phonePage = document.querySelector(".phone-layout")
    if (!phonePage.classList.contains("_phone-search--active"))
      phonePage.classList.add("_phone-search--active")
    page.classList.remove("_yt-searching")
    page.classList.remove("_yt-search-result--active")
    page.classList.remove("_yt-no-result")
    page.classList.add("_yt-not-url")
    internalTrace.activePage = "HOME_INVALID_URL"   
    return;
  }
  
  
}