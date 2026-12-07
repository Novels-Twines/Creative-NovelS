const STORAGE_KEY="novels-twines-reader-preferences";
const DEFAULTS={fontSize:19,wide:false,theme:"classic"};
function readPreferences(){
 try{
  const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||"{}");
  return {...DEFAULTS,...saved,theme:saved.theme||(saved.night?"night":"classic")};
 }catch{return {...DEFAULTS}}
}
let preferences={...DEFAULTS};
function save(){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(preferences))}catch{/* Preferences remain active for this visit. */}}
function apply(){
 const paper=document.querySelector("#readerContent");
 const width=document.querySelector("#readerWidthToggle");
 const themeButton=document.querySelector("#readerThemeToggle");
 if(!paper)return;
 paper.style.setProperty("--reader-font-size",preferences.fontSize+"px");
 paper.classList.toggle("reader-wide",preferences.wide);
 ["classic","sepia","night"].forEach(theme=>paper.classList.toggle("reader-"+theme,preferences.theme===theme));
 paper.dataset.readerTheme=preferences.theme;
 if(width){width.setAttribute("aria-pressed",String(preferences.wide));width.textContent=preferences.wide?"Narrow page":"Wide page"}
 if(themeButton){
  const labels={classic:"Theme: Classic",sepia:"Theme: Sepia",night:"Theme: Night"};
  themeButton.setAttribute("aria-label","Change reading theme. Current theme: "+preferences.theme);
  themeButton.setAttribute("aria-pressed",String(preferences.theme!=="classic"));
  themeButton.textContent=labels[preferences.theme]||labels.classic;
  themeButton.title="Switch between classic paper, sepia paper and night reading";
 }
}
export function setReaderMode(kind){const page=document.querySelector("#page-reader");if(page)page.dataset.readerKind=kind==="ColorNovel"?"color":"text"}
export function initReaderControls(){
 preferences=readPreferences();
 document.querySelector("#readerFontDown")?.addEventListener("click",()=>{preferences.fontSize=Math.max(15,preferences.fontSize-1);apply();save()});
 document.querySelector("#readerFontUp")?.addEventListener("click",()=>{preferences.fontSize=Math.min(25,preferences.fontSize+1);apply();save()});
 document.querySelector("#readerWidthToggle")?.addEventListener("click",()=>{preferences.wide=!preferences.wide;apply();save()});
 document.querySelector("#readerThemeToggle")?.addEventListener("click",()=>{const themes=["classic","sepia","night"];preferences.theme=themes[(themes.indexOf(preferences.theme)+1)%themes.length];apply();save()});
 document.querySelector("#readerReset")?.addEventListener("click",()=>{preferences={...DEFAULTS};apply();save()});
 apply();
}

const PROGRESS_KEY="novels-twines-reading-progress";
const BOOKMARK_KEY="novels-twines-episode-bookmarks";
function readStore(key,fallback){try{return JSON.parse(localStorage.getItem(key)||JSON.stringify(fallback))}catch{return fallback}}
function writeStore(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{/* Keep the current session usable when storage is unavailable. */}}
export function getReadingProgress(storyId){return readStore(PROGRESS_KEY,{})[storyId]||null}
export function saveReadingProgress(storyId,episodeIndex,scrollPercent=0){const all=readStore(PROGRESS_KEY,{});all[storyId]={episodeIndex,scrollPercent:Math.max(0,Math.min(100,Math.round(scrollPercent))),updatedAt:new Date().toISOString()};writeStore(PROGRESS_KEY,all)}
export function isEpisodeBookmarked(storyId,episodeIndex){return readStore(BOOKMARK_KEY,[]).some(item=>item.storyId===storyId&&item.episodeIndex===episodeIndex)}
export function toggleEpisodeBookmark(storyId,episodeIndex,title){const all=readStore(BOOKMARK_KEY,[]);const index=all.findIndex(item=>item.storyId===storyId&&item.episodeIndex===episodeIndex);if(index>=0)all.splice(index,1);else all.push({storyId,episodeIndex,title,createdAt:new Date().toISOString()});writeStore(BOOKMARK_KEY,all);return index<0}
export function getAllReadingProgress(){return readStore(PROGRESS_KEY,{})}
export function getAllEpisodeBookmarks(){return readStore(BOOKMARK_KEY,[])}
export function clearReadingProgress(storyId){const all=readStore(PROGRESS_KEY,{});delete all[storyId];writeStore(PROGRESS_KEY,all)}
