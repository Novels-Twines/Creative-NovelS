import { initTheme } from "./theme.js";
import { initReaderControls, setReaderMode, getReadingProgress, saveReadingProgress, isEpisodeBookmarked, toggleEpisodeBookmark, getAllReadingProgress, getAllEpisodeBookmarks, clearReadingProgress } from "./reader.js";
import { loadCharacters } from "./characters.js";
import { loadUpcoming } from "./upcoming.js";

const CONTENT_BASE="https://raw.githubusercontent.com/Novels-Twines/Novels-Twines-Content/main/";
const CONTENT_FALLBACK_BASE="https://cdn.jsdelivr.net/gh/Novels-Twines/Novels-Twines-Content@main/";
const $=s=>document.querySelector(s);
let stories=[],colorStories=[],characters=[],upcomingStories=[],currentStory=null,currentEpisode=0,episodeCache=new Map(),episodeRequestId=0,progressFrame=0;
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
function contentPath(path){
 const segments=String(path||"").replace(/\\/g,"/").split("/");
 if(!segments.length||segments.some(segment=>!segment||segment==="."||segment===".."))throw new Error("Invalid content path.");
 return segments.map(encodeURIComponent).join("/");
}
async function fetchContent(path){
 const encoded=contentPath(path),errors=[];
 for(const base of [CONTENT_BASE,CONTENT_FALLBACK_BASE]){
  try{
   const response=await fetch(base+encoded,{cache:"default",credentials:"omit"});
   if(!response.ok)throw new Error("HTTP "+response.status);
   return response;
  }catch(error){errors.push(new URL(base).host+": "+error.message)}
 }
 throw new Error("Could not retrieve "+path+". Tried primary and backup content sources ("+errors.join("; ")+").");
}
async function fetchJson(path){const response=await fetchContent(path);try{return await response.json()}catch(error){throw new Error("Invalid JSON in "+path+": "+error.message)}}
function normalizeEntry(meta,kind,index){
 const id=String(meta.id||"").trim();
 if(!/^[a-z0-9][a-z0-9-]*$/i.test(id))throw new Error("A catalogue entry contains an invalid story ID.");
 const episodeIds=Array.isArray(meta.episodeIds)?meta.episodeIds:[];
 const episodes=episodeIds.map((episodeId,i)=>({
  id:String(episodeId||"episode-"+String(i+1).padStart(3,"0")),
  order:i+1,
  file:(kind==="ColorNovel"?"color-novels/":"novels/")+id+"/episodes/episode-"+String(i+1).padStart(3,"0")+".md"
 }));
 const genres=Array.isArray(meta.genre)?meta.genre.filter(Boolean):[meta.genre||"General"];
 return {...meta,id,type:kind,genre:genres[0]||"General",genres:genres.length?genres:["General"],episodesList:episodes,episodes:episodes.length,episodeTitles:[],glyph:["✦","◉","◇","❧","♛","✧","☼","❀"][index%8],tone:index%6+1,updated:meta.status==="published"?"Published":"Recently added"};
}
function parseEpisodeMarkdown(markdown,path){
 const match=markdown.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/);
 if(!match)throw new Error("Episode file has invalid frontmatter: "+path);
 const fields={};
 match[1].split(/\r?\n/).forEach(line=>{const part=line.match(/^([A-Za-z][A-Za-z0-9]*):\s*(.*)$/);if(part)fields[part[1]]=part[2].replace(/^["']|["']$/g,"")});
 return {...fields,body:match[2].trim()};
}
async function fetchEpisodeText(path){
 const response=await fetchContent(path);
 return response.text();
}
async function loadGroup(entries,kind){
 const ids=(entries||[]).map(entry=>typeof entry==="string"?entry:entry&&entry.id).filter(Boolean);
 const loaded=await Promise.all(ids.map(id=>fetchJson((kind==="ColorNovel"?"color-novels/":"novels/")+id+"/novel.json")));
 return Promise.all(loaded.filter(meta=>meta.status==="published").map(async(meta,index)=>{
  const item=normalizeEntry(meta,kind,index);
  const checked=await Promise.all(item.episodesList.map(async episodeRef=>{
   try{
    const episode=parseEpisodeMarkdown(await fetchEpisodeText(episodeRef.file),episodeRef.file);
    if(episode.status==="published")episodeCache.set(episodeRef.file,episode);
    return episode.status==="published"?{...episodeRef,title:episode.title||episodeRef.id}:null;
   }catch(error){console.warn("Skipping unavailable episode:",episodeRef.id,error);return null}
  }));
  item.episodesList=checked.filter(Boolean);item.episodes=item.episodesList.length;item.episodeTitles=item.episodesList.map(episode=>episode.title);
  return item;
 }));
}
async function loadLibrary(){
 const novelStatus=$("#novelStatus"),colorStatus=$("#colorStatus");
 for(const status of [novelStatus,colorStatus]){status.classList.remove("error");status.textContent="Connecting to the content library…"}
 try{
  const catalog=await fetchJson("catalog/index.json");
  const [novelItems,colorItems]=await Promise.all([loadGroup(catalog.novels,"Novel"),loadGroup(catalog.colorNovels,"ColorNovel")]);
  stories=novelItems;colorStories=colorItems;
  render();renderMyLibrary();openSharedEpisodeRoute();
  novelStatus.textContent=stories.length?"Showing approved, published novels from the content repository.": "No published novels yet. Approved stories will appear here when they are added to the public catalogue.";
  colorStatus.textContent=colorStories.length?"Showing approved, published ColorNovels from the content repository.":"No published ColorNovels yet. Approved collections will appear here when they are added to the public catalogue.";
 }catch(error){
  console.error("Content library loading failed:",error);
  const message=error&&error.message?error.message:"An unknown network or content error occurred.";
  novelStatus.textContent="The library could not be loaded. "+message+" ";
  novelStatus.classList.add("error");
  colorStatus.textContent="ColorNovels could not be loaded because the shared content catalogue request failed. ";
  colorStatus.classList.add("error");
  for(const status of [novelStatus,colorStatus]){
   const retry=document.createElement("button");
   retry.type="button";retry.className="outline-button";retry.textContent="Retry";
   retry.addEventListener("click",loadLibrary);status.appendChild(retry);
  }
  $("#resultCount").textContent="Library unavailable";
  renderMyLibrary();
 }
}
function coverMarkup(s){return s.cover?'<img class="cover-image" src="'+escapeHtml(CONTENT_BASE+contentPath(s.cover))+'" alt="Cover of '+escapeHtml(s.title)+'" loading="lazy" onerror="this.parentElement.classList.remove(\'has-cover\');this.remove()">':""}
function card(s){const index=(s.type==="ColorNovel"?colorStories:stories).indexOf(s)+1;const colorClass=s.type==="ColorNovel"?" color-novel-card":"";return '<article class="novel-card'+colorClass+'" data-story="'+escapeHtml(s.id)+'" tabindex="0" role="button" aria-label="Open '+escapeHtml(s.title)+'"><div class="cover-art tone-'+s.tone+(s.cover?' has-cover':'')+'">'+coverMarkup(s)+'<span class="cover-index">NT / '+String(index).padStart(2,"0")+'</span><span class="cover-glyph">'+escapeHtml(s.glyph)+'</span><span class="cover-kind">'+escapeHtml(s.type.toUpperCase())+'</span></div><div class="card-body"><div class="card-meta"><span>'+escapeHtml(s.genres.join(", "))+'</span><span>'+(s.type==="ColorNovel"?"ILLUSTRATED STORY":"SERIAL STORY")+'</span></div><h3>'+escapeHtml(s.title)+'</h3><div class="card-author">by '+escapeHtml(s.author)+'</div><div class="card-bottom"><span>'+s.episodes+' episode'+(s.episodes===1?"":"s")+'</span><span class="status-tag">'+escapeHtml(s.updated)+'</span></div></div></article>'}
function normalizeSearch(value){return String(value||"").normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"").toLocaleLowerCase().trim()}
function filterStories(items,searchSelector,genreSelector,sortSelector){
 const query=normalizeSearch($(searchSelector)?.value||"");
 const genre=genreSelector?$(genreSelector).value:"all";
 const sort=sortSelector?$(sortSelector).value:"featured";
 return items.filter(story=>(genre==="all"||story.genres.includes(genre))&&normalizeSearch([story.title,story.author,...story.genres].join(" ")).includes(query))
  .sort((a,b)=>{
   if(sort==="az")return a.title.localeCompare(b.title);
   if(sort==="za")return b.title.localeCompare(a.title);
   if(sort==="newest")return String(b.updatedAt||b.publishedAt||"").localeCompare(String(a.updatedAt||a.publishedAt||""));
   return 0;
  });
}
function filtered(){return filterStories(stories,"#novelSearch","#genreFilter","#sortFilter")}
function filteredColorStories(){return filterStories(colorStories,"#colorSearch",null,"#colorSortFilter")}
function renderSiteStats(){$("#statNovelCount").textContent=String(stories.length).padStart(2,"0");$("#statEpisodeCount").textContent=String([...stories,...colorStories].reduce((sum,story)=>sum+story.episodesList.length,0));$("#statColorCount").textContent=String(colorStories.length).padStart(2,"0");}
function render(){
 renderSiteStats();
 const genreFilter=$("#genreFilter");
 const selectedGenre=genreFilter.value;
 const availableGenres=[...new Set(stories.flatMap(story=>story.genres))].sort((a,b)=>a.localeCompare(b));
 genreFilter.innerHTML='<option value="all">All genres</option>'+availableGenres.map(genre=>'<option value="'+escapeHtml(genre)+'">'+escapeHtml(genre)+'</option>').join("");
 genreFilter.value=availableGenres.includes(selectedGenre)?selectedGenre:"all";
 const matches=filtered();
 const latest=stories.slice(0,4);
 document.querySelector("#latestGrid").closest(".content-section").hidden=stories.length<2;
 $("#latestGrid").innerHTML=latest.map(card).join("")||'<div class="empty-state"><strong>Stories are being prepared</strong>New novels will appear here after their chapters are reviewed and approved.</div>';
 $("#novelGrid").innerHTML=matches.map(card).join("")||'<div class="empty-state"><strong>No matching novels</strong>Try another title, author, or genre. Published stories will appear here when they are ready.</div>';
 const colorMatches=filteredColorStories();
 $("#colorGrid").innerHTML=colorMatches.map(card).join("")||'<div class="empty-state"><strong>No matching ColorNovels</strong>Try another title or author. Published illustrated stories will appear here when ready.</div>';
 $("#colorResultCount").textContent=colorMatches.length+" illustrated stor"+(colorMatches.length===1?"y":"ies");
 const featured=stories[0];
 const featuredHost=$("#featuredStory");
 if(featured){
  featuredHost.innerHTML='<button class="featured-story-button" type="button" data-story="'+escapeHtml(featured.id)+'"><span class="featured-art tone-'+featured.tone+'">'+(featured.cover?'<img src="'+escapeHtml(CONTENT_BASE+contentPath(featured.cover))+'" alt="" loading="lazy">':'<span class="featured-art-glyph">'+escapeHtml(featured.glyph)+'</span>')+'<span class="featured-art-stamp">NOVELS-TWINES ORIGINAL</span></span><span class="featured-copy"><span class="eyebrow">START YOUR NEXT JOURNEY</span><strong>'+escapeHtml(featured.title)+'</strong><span class="featured-author">By '+escapeHtml(featured.author)+' · '+escapeHtml(featured.genres.join(", "))+'</span><span class="featured-description">'+escapeHtml(featured.description||"Open this story and explore its published episodes.")+'</span><span class="featured-cta">Explore this novel <span aria-hidden="true">↗</span></span></span></button>';
  const heroCover=$("#heroFeatureCover");
  heroCover.innerHTML=featured.cover?'<img src="'+escapeHtml(CONTENT_BASE+contentPath(featured.cover))+'" alt="Cover of '+escapeHtml(featured.title)+'" loading="lazy"><span class="hero-cover-caption">'+escapeHtml(featured.title)+'</span>':'<div class="feature-cover-placeholder"><span>NT</span><strong>'+escapeHtml(featured.title)+'</strong><small>FEATURED STORY</small></div>';
  heroCover.dataset.story=featured.id;heroCover.setAttribute("role","button");heroCover.setAttribute("tabindex","0");heroCover.setAttribute("aria-label","Open featured novel "+featured.title);
 }else{
  featuredHost.innerHTML='<div class="featured-placeholder"><span>FEATURED</span><strong>Stories are on their way</strong><p>Published novels will appear here when available.</p></div>';
  $("#heroFeatureCover").innerHTML='<div class="feature-cover-placeholder"><span>NT</span><strong>THE NEXT<br>GREAT STORY</strong><small>DISCOVER BELOW</small></div>';
  $("#heroFeatureCover").removeAttribute("data-story");$("#heroFeatureCover").removeAttribute("role");$("#heroFeatureCover").removeAttribute("tabindex");
 }
 const genreNames=[...new Set(stories.flatMap(story=>story.genres))].slice(0,8);
 $("#homeGenreChips").innerHTML=genreNames.length?genreNames.map(genre=>'<button type="button" data-genre="'+escapeHtml(genre)+'">'+escapeHtml(genre)+'</button>').join(""):'<span class="genre-empty">Genres will appear as published stories are added.</span>';
 const recentEpisodes=stories.flatMap(story=>story.episodesList.map((episode,index)=>({story,episode,index}))).slice(0,4);
 document.querySelector(".latest-episodes-section > .section-heading").hidden=recentEpisodes.length===0;
 $("#latestEpisodesGrid").hidden=recentEpisodes.length===0;
 $("#latestEpisodesGrid").innerHTML=recentEpisodes.length?recentEpisodes.map(item=>'<button class="latest-episode-card" type="button" data-story="'+escapeHtml(item.story.id)+'" data-open-episode="'+item.index+'"><span class="episode-card-mark">'+escapeHtml(item.story.glyph)+'</span><span class="episode-card-copy"><small>'+escapeHtml(item.story.title)+'</small><strong>'+escapeHtml(item.episode.title||("Episode "+(item.index+1)))+'</strong><span>Read episode <span aria-hidden="true">→</span></span></span></button>').join(""):'<div class="empty-state"><strong>New chapters will appear here</strong>Published episodes from the library will be featured in this section.</div>';
 $("#resultCount").textContent=matches.length+" stories";
}
function renderMyLibrary(){
 const host=$("#myLibraryContent");if(!host)return;
 const progress=getAllReadingProgress(),bookmarks=getAllEpisodeBookmarks();
 const progressItems=Object.entries(progress).map(([id,value])=>({story:[...stories,...colorStories].find(s=>s.id===id),id,...value})).filter(item=>item.story);
 const bookmarkItems=bookmarks.map(item=>({...item,story:[...stories,...colorStories].find(s=>s.id===item.storyId)})).filter(item=>item.story&&item.story.episodesList[item.episodeIndex]);
 const progressHtml=progressItems.length?progressItems.sort((a,b)=>(b.updatedAt||"").localeCompare(a.updatedAt||"")).map(item=>'<article class="library-item"><div class="library-item-copy"><small>'+escapeHtml(item.story.title)+'</small><strong>'+escapeHtml(item.story.episodesList[item.episodeIndex]?.title||"Episode "+(item.episodeIndex+1))+'</strong><span>Episode '+(item.episodeIndex+1)+' of '+item.story.episodesList.length+' · '+(item.scrollPercent||0)+'% through</span></div><button class="primary-button" type="button" data-library-resume="'+escapeHtml(item.id)+'" data-episode-index="'+item.episodeIndex+'">Continue →</button><button class="library-remove" type="button" data-library-clear="'+escapeHtml(item.id)+'" aria-label="Remove reading progress for '+escapeHtml(item.story.title)+'">Remove</button></article>').join(""):'<div class="empty-state"><strong>Your reading journey starts here</strong>Open a novel and your latest reading position will be saved on this device.</div>';
 const bookmarkHtml=bookmarkItems.length?bookmarkItems.map(item=>'<article class="library-item"><div class="library-item-copy"><small>'+escapeHtml(item.story.title)+'</small><strong>'+escapeHtml(item.title||"Episode "+(item.episodeIndex+1))+'</strong><span>Saved episode bookmark</span></div><button class="outline-button" type="button" data-library-bookmark="'+escapeHtml(item.storyId)+'" data-episode-index="'+item.episodeIndex+'">Open →</button><button class="library-remove" type="button" data-library-unbookmark="'+escapeHtml(item.storyId)+'" data-episode-index="'+item.episodeIndex+'" aria-label="Remove bookmark">Remove</button></article>').join(""):'<div class="empty-state"><strong>No bookmarked episodes yet</strong>Use the bookmark control while reading to save an episode for later.</div>';
 host.innerHTML='<section class="library-section"><div class="section-heading"><div><div class="eyebrow">PICK UP WHERE YOU LEFT OFF</div><h2>Reading progress</h2></div><span class="section-note">Saved in this browser</span></div><div class="library-list">'+progressHtml+'</div></section><section class="library-section"><div class="section-heading"><div><div class="eyebrow">YOUR PERSONAL COLLECTION</div><h2>Bookmarked episodes</h2></div><span class="section-note">'+bookmarkItems.length+' saved</span></div><div class="library-list">'+bookmarkHtml+'</div></section><p class="library-privacy-note">Your reading history and bookmarks are stored locally in this browser. They are not uploaded to an account or shared across devices. Clearing browser site data will remove them.</p>';
}
function renderCharacterCard(character){
 const image=character.image?'<img src="'+escapeHtml(CONTENT_BASE+contentPath(character.image))+'" alt="" loading="lazy">':'<span class="character-avatar-mark">'+escapeHtml((character.name||"?").slice(0,1).toUpperCase())+'</span>';
 const novel=stories.find(story=>story.id===character.novelId);
 return '<button class="character-card" type="button" data-character="'+escapeHtml(character.id)+'"><span class="character-card-art">'+image+'</span><span class="character-card-copy"><small>'+escapeHtml(character.role||"STORY CHARACTER")+'</small><strong>'+escapeHtml(character.name)+'</strong><span>'+escapeHtml(novel?novel.title:"Published story")+'</span></span></button>';
}
function renderUpcomingCard(item){
 const image=item.cover?'<img src="'+escapeHtml(CONTENT_BASE+contentPath(item.cover))+'" alt="" loading="lazy">':'<span class="upcoming-art-mark">NT</span>';
 const date=item.dateConfirmed===true&&item.expectedDate?'<span class="upcoming-date">Expected '+escapeHtml(item.expectedDate)+'</span>':'<span class="upcoming-date">Release date to be announced</span>';
 return '<article class="upcoming-card"><div class="upcoming-card-art">'+image+'<span class="coming-soon-label">COMING SOON</span></div><div class="upcoming-card-copy"><small>'+escapeHtml(item.genre||"UPCOMING STORY")+'</small><h2>'+escapeHtml(item.title)+'</h2><p>'+escapeHtml(item.teaser||"A new story is on its way.")+'</p>'+date+'</div></article>';
}
function renderPublicExtras(){
 document.querySelector(".home-characters-teaser").hidden=characters.length===0;
 document.querySelector(".home-upcoming-teaser").hidden=upcomingStories.length===0;
 document.querySelector(".feature-banner").hidden=colorStories.length===0;
 const characterCards=characters.map(renderCharacterCard);
 $("#charactersGrid").innerHTML=characterCards.join("")||'<div class="empty-state"><strong>No public character profiles yet</strong>Character profiles will appear after they are approved and published.</div>';
 $("#homeCharactersGrid").innerHTML=characterCards.slice(0,3).join("")||'<div class="empty-state"><strong>Characters are coming</strong>Approved public profiles will be featured here.</div>';
 const upcomingCards=upcomingStories.map(renderUpcomingCard);
 $("#upcomingGrid").innerHTML=upcomingCards.join("")||'<div class="empty-state"><strong>No upcoming announcements yet</strong>Approved announcements will appear here when they are ready.</div>';
 $("#homeUpcomingGrid").innerHTML=upcomingCards.slice(0,2).join("")||'<div class="empty-state"><strong>More stories are on the horizon</strong>Approved announcements will appear here.</div>';
}
async function loadPublicExtras(){
 const characterStatus=$("#charactersStatus"),upcomingStatus=$("#upcomingStatus");
 try{
  characters=await loadCharacters(fetchJson,stories);
  characterStatus.textContent=characters.length?"Showing approved and published public character profiles.":"No approved public character profiles are available yet.";
 }catch(error){characters=[];characterStatus.textContent="Character profiles are not available yet.";console.info("Optional character catalogue unavailable:",error)}
 try{
  upcomingStories=await loadUpcoming(fetchJson);
  upcomingStatus.textContent=upcomingStories.length?"Showing approved and published upcoming-story announcements.":"No approved upcoming-story announcements are available yet.";
 }catch(error){upcomingStories=[];upcomingStatus.textContent="Upcoming announcements are not available yet.";console.info("Optional upcoming catalogue unavailable:",error)}
 renderPublicExtras();renderMyLibrary();
}
function openCharacter(id){
 const character=characters.find(item=>item.id===id);if(!character)return;
 const novel=stories.find(story=>story.id===character.novelId);
 const image=character.image?'<img src="'+escapeHtml(CONTENT_BASE+contentPath(character.image))+'" alt="'+escapeHtml(character.name)+'">':'<div class="character-profile-placeholder">'+escapeHtml((character.name||"?").slice(0,1).toUpperCase())+'</div>';
 $("#characterProfile").innerHTML='<div class="character-profile-art">'+image+'</div><div class="character-profile-copy"><div class="eyebrow">CHARACTER PROFILE</div><h1>'+escapeHtml(character.name)+'</h1><div class="character-role">'+escapeHtml(character.role||"Story character")+'</div><p>'+escapeHtml(character.introduction||"A character in the Novels-Twines story collection.")+'</p><div class="character-related"><small>FEATURED IN</small><strong>'+escapeHtml(novel?novel.title:"A published Novels-Twines story")+'</strong>'+(novel?'<button class="primary-button" type="button" data-story="'+escapeHtml(novel.id)+'">Explore this novel →</button>':'')+'</div></div>';
 go("character-detail");
}
function go(p){
 const target=$("#page-"+p);if(!target)return;
 if(p!=="reader"&&location.hash)history.replaceState(null,"",location.pathname+location.search);
 document.querySelectorAll(".page").forEach(page=>{page.classList.remove("active");page.setAttribute("aria-hidden","true")});
 target.classList.add("active");target.setAttribute("aria-hidden","false");
 document.querySelectorAll(".nav-link").forEach(link=>{
  const active=link.dataset.page===(p==="character-detail"?"characters":p);
  link.classList.toggle("active",active);
  if(active)link.setAttribute("aria-current","page");else link.removeAttribute("aria-current");
 });
 $("#mainNav").classList.remove("open");$("#mobileMenu").setAttribute("aria-expanded","false");
 window.scrollTo({top:0,behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
}
function getEpisodePath(story,index){return story.episodesList[index].file}
async function getEpisode(story,index){
 const path=getEpisodePath(story,index);
 if(episodeCache.has(path))return episodeCache.get(path);
 const episode=parseEpisodeMarkdown(await fetchEpisodeText(path),path);
 if(episode.status!=="published")throw new Error("This episode is not published.");
 episodeCache.set(path,episode);return episode;
}
function renderInlineMarkdown(value){
 let text=escapeHtml(value);
 text=text.replace(/`([^`]+)`/g,"<code>$1</code>");
 text=text.replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>");
 text=text.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g,"$1<em>$2</em>");
 return text;
}
function cleanEpisodeBody(source){
 const blocks=String(source||"").replace(/\r/g,"").trim().split(/\n{2,}/);
 const cleaned=[];
 const nextNumber=currentEpisode+2;
 const nextTeaser=new RegExp("^(?:Chapter|Episode)\\s+0?"+nextNumber+"\\s*[–—:-]","i");
 let skippingLegacyTeaser=false,skippingCharacterList=false;
 for(let index=0;index<blocks.length;index++){
  const value=blocks[index].trim();
  if(!value||/^[-*_]{3,}$/.test(value))continue;
  const normalizedTitle=value.replace(/^#{1,6}\s*/,"").replace(/^\*{1,2}/,"").replace(/\*{1,2}$/,"").trim();
  if(/^Next Episode Preview$/i.test(normalizedTitle)){skippingLegacyTeaser=true;continue}
  if(nextTeaser.test(normalizedTitle)){skippingLegacyTeaser=true;continue}
  if(skippingLegacyTeaser){
   if(/^\*{0,4}\s*Story Continuity\s*\*{0,4}$/i.test(value)){
    skippingLegacyTeaser=false;cleaned.push("Story Continuity");continue;
   }
   continue;
  }
  if(/^\*\*Main Characters:\*\*$/i.test(value)){skippingCharacterList=true;continue}
  if(skippingCharacterList){
   if(value.split("\n").every(line=>/^[-*]\s+/.test(line.trim())))continue;
   skippingCharacterList=false;
  }
  if(/^\*{0,2}Next Episode:\*{0,2}/i.test(value))continue;
  if(/^\*{0,2}Final Quote:\*{0,2}/i.test(value))continue;
  if(index===0&&(/^(?:#{1,3}\s*)?(?:Episode|Chapter)\s+\d+\s*[–—:-]/i.test(value)))continue;
  if(/^(?:\*\*)?(?:Genre|Main Characters|Featured Vehicle|Vehicle|Chapter Theme|Episode Theme|Route|Next Destination|Previous Destination|Episode Route)(?:\*\*)?:/i.test(value))continue;
  if(value.split("\n").every(line=>/^\*\*(?:Genre|Main Characters|Featured Vehicle|Vehicle|Chapter Theme|Episode Theme|Route|Next Destination|Previous Destination|Episode Route):\*\*/i.test(line.trim())))continue;
  cleaned.push(value);
 }
 return cleaned.join("\n\n");
}
function renderMarkdown(source,story){
 const blocks=String(source||"").trim().split(/\n{2,}/);
 const output=[];
 const isTableRow=value=>value.includes("|")&&value.split("|").length>=2;
 const tableCells=value=>value.split("|").map(cell=>cell.trim().replace(/^\*+|\*+$/g,"")).filter((cell,index,all)=>!(index===0&&cell==="")&&!(index===all.length-1&&cell===""));
 for(let i=0;i<blocks.length;i++){
  const value=blocks[i].trim();
  if(!value)continue;
  if(isTableRow(value)){
   const rows=[];
   while(i<blocks.length&&isTableRow(blocks[i].trim())){
    const cells=tableCells(blocks[i].trim());
    if(!cells.every(cell=>/^:?-{3,}:?$/.test(cell)))rows.push(cells);
    i++;
   }
   i--;
   if(rows.length){
    const header=rows[0],body=rows.slice(1);
    output.push('<div class="novel-continuity-table-wrap"><table class="novel-continuity-table"><thead><tr>'+header.map(cell=>'<th scope="col">'+renderInlineMarkdown(cell)+'</th>').join("")+'</tr></thead><tbody>'+body.map(row=>'<tr>'+header.map((_,index)=>'<td>'+renderInlineMarkdown(row[index]||"")+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>');
   }
   continue;
  }
  const legacyHeading=value.replace(/^\*{1,4}\s*/,"").replace(/\*{1,4}$/,"").trim();
  if(/^Story Continuity$/i.test(legacyHeading)){
   output.push('<h2 class="novel-section-heading novel-continuity-heading">Story continuity</h2>');continue;
  }
  const normalizedEnd=value.replace(/^#{1,6}\s*/,"").trim();
  if(/^End of (?:Chapter|Episode)\s+\d+/i.test(normalizedEnd)){
   output.push('<div class="novel-episode-end"><span>✦</span><p>End of episode</p><span>✦</span></div>');continue;
  }
  if(/^To Be Continued[.!…]*$/i.test(value)){
   output.push('<p class="novel-continuation">To be continued…</p>');continue;
  }
  if(/^[-*_]{3,}$/.test(value)){
   output.push('<div class="novel-scene-break" role="separator" aria-label="Scene break"><span>✦</span><i></i><span>✦</span></div>');continue;
  }
  const image=value.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
  if(image){
   const alt=escapeHtml(image[1]||"Story artwork"),path=image[2].trim();
   if(path.startsWith("/")||path.includes("..")||/^[a-z]+:/i.test(path))continue;
   const src=CONTENT_BASE+contentPath(path);
   output.push('<figure class="story-artwork-page"><img src="'+escapeHtml(src)+'" alt="'+alt+'" loading="lazy"><figcaption>'+alt+'</figcaption></figure>');continue;
  }
  const lines=value.split("\n").map(line=>line.trim()).filter(Boolean);
  const settings=lines.map(line=>line.match(/^\*\*(Location|Time):\*\*\s*(.*)$/));
  if(settings.length&&settings.every(Boolean)){
   output.push('<div class="novel-scene-setting">'+settings.map(match=>'<span><small>'+escapeHtml(match[1])+'</small>'+renderInlineMarkdown(match[2])+'</span>').join("")+'</div>');continue;
  }
  if(/^\*\*ON-SCREEN TEXT:\*\*$/i.test(value)&&blocks[i+1]){
   const caption=blocks[i+1].trim().replace(/^\*+|\*+$/g,"");
   output.push('<div class="novel-screen-caption"><span>ON-SCREEN TEXT</span><p>'+renderInlineMarkdown(caption)+'</p></div>');
   i++;continue;
  }
  if(lines.every(line=>/^#{1,3}\s/.test(line))){
   output.push(lines.map(line=>{const n=line.match(/^(#{1,3})\s(.*)$/);return n?'<h'+n[1].length+' class="novel-section-heading">'+renderInlineMarkdown(n[2])+'</h'+n[1].length+'>':""}).join(""));continue;
  }
  if(lines.length===1&&/^\d+[.)]\s+/.test(lines[0])){
   output.push('<h2 class="novel-section-heading">'+renderInlineMarkdown(lines[0].replace(/^\d+[.)]\s+/,""))+'</h2>');continue;
  }
  if(lines.every(line=>/^>\s?/.test(line))){
   output.push('<blockquote class="novel-epigraph">'+lines.map(line=>renderInlineMarkdown(line.replace(/^>\s?/,""))).join("<br>")+'</blockquote>');continue;
  }
  if(lines.length===1&&/^«[“"]?[\s\S]+[”"]?»$/.test(lines[0])){
   const quote=lines[0].replace(/^«[“"]?/,"").replace(/[”"]?»$/,"");
   output.push('<blockquote class="novel-epigraph">'+renderInlineMarkdown(quote)+'</blockquote>');continue;
  }
  if(lines.every(line=>/^[-*]\s/.test(line))){
   output.push('<ul class="novel-list">'+lines.map(line=>'<li>'+renderInlineMarkdown(line.replace(/^[-*]\s/,""))+'</li>').join("")+'</ul>');continue;
  }
  const speakerOnly=value.match(/^([A-Z][A-Za-z .'-]{1,34})(?:\s+\((?:thinking|quietly|softly|angrily|happily|sadly|whispering|shouting)[^)]*\))?:?$/i);
  const nextBlock=blocks[i+1]?.trim()||"";
  if(speakerOnly&&/^[“"‘'].+[”"’']$/.test(nextBlock)){
   const speaker=speakerOnly[1].trim();
   const thought=/thinking|thought|inner voice/i.test(value);
   output.push('<p class="novel-dialogue'+(thought?' is-thought':'')+'"><span class="dialogue-speaker">'+renderInlineMarkdown(speaker)+'</span><span class="dialogue-text">'+renderInlineMarkdown(nextBlock)+'</span></p>');
   i++;continue;
  }
  const dialogue=lines.map(line=>{
   const match=line.match(/^\*\*([^*]+):\*\*\s*(.*)$/)||line.match(/^([A-Z][A-Za-z .'-]{1,34}):\s+(.+)$/);
   if(!match)return null;
   const speaker=match[1].trim(),thought=/thinking|thought|inner voice/i.test(speaker);
   return '<p class="novel-dialogue'+(thought?' is-thought':'')+'"><span class="dialogue-speaker">'+renderInlineMarkdown(speaker.replace(/\s*\((?:thinking|thought)[^)]*\)/i,""))+'</span><span class="dialogue-text">'+renderInlineMarkdown(match[2])+'</span></p>';
  });
  if(dialogue.every(Boolean)){output.push(dialogue.join(""));continue}
  output.push('<p class="novel-narration">'+lines.map(renderInlineMarkdown).join(" ")+'</p>');
 }
 return output.join("");
}
function renderNextEpisodeCard(story,index){
 const next=story.episodesList[index+1];
 if(!next)return "";
 const number=String(index+2).padStart(3,"0");
 return '<aside class="novel-next-episode" aria-label="Next episode"><span class="novel-next-label">UP NEXT IN THIS STORY</span><h2>Episode '+number+'</h2><p>'+escapeHtml(next.title||"Continue the story")+'</p><button class="novel-next-button" type="button" data-episode="'+(index+1)+'">Continue reading <span aria-hidden="true">→</span></button></aside>';
}
function openSharedEpisodeRoute(){const match=location.hash.match(/^#([^/]+)\/(\d+)$/);if(!match)return;let id;try{id=decodeURIComponent(match[1])}catch{return}const episodeIndex=Math.max(0,Number(match[2])-1);if(![...stories,...colorStories].some(story=>story.id===id))return;openStory(id).then(()=>openEpisode(episodeIndex));}
async function openStory(id){
 const selected=[...stories,...colorStories].find(s=>s.id===id);
 if(!selected)return;
 currentStory=selected;
 const s=currentStory;
 const cover='<div class="detail-cover cover-art tone-'+s.tone+(s.cover?' has-cover':'')+'">'+coverMarkup(s)+'<span class="cover-glyph">'+escapeHtml(s.glyph)+'</span></div>';
 $("#detailContent").innerHTML=cover+'<div class="detail-copy"><div class="eyebrow">'+escapeHtml(s.type.toUpperCase())+' / '+escapeHtml(s.genres.join(", ").toUpperCase())+'</div><h1>'+escapeHtml(s.title)+'</h1><div class="card-author">Written by '+escapeHtml(s.author)+' · '+s.episodes+' episodes</div><p class="description">'+escapeHtml(s.description)+'</p><div class="detail-tags">'+s.genres.map(g=>'<span>'+escapeHtml(g)+'</span>').join("")+'<span>'+escapeHtml(s.type)+'</span><span>Novels-Twines</span></div><h2>Episodes</h2><div class="episode-list">'+(s.episodesList.length?s.episodesList.map((ep,i)=>'<button class="episode-row" data-episode="'+i+'"><span>Episode '+String(i+1).padStart(2,"0")+' — '+escapeHtml(ep.id)+'</span><small>Read →</small></button>').join(""):'<p class="description">No published episodes are available yet.</p>')+'</div></div>';
 const savedProgress=getReadingProgress(s.id);
 if(savedProgress&&s.episodesList[savedProgress.episodeIndex]){const resume=s.episodesList[savedProgress.episodeIndex];const resumeButton=document.createElement("button");resumeButton.type="button";resumeButton.className="resume-reading-button";resumeButton.dataset.resumeReading=String(savedProgress.episodeIndex);resumeButton.textContent="Continue reading · "+(resume.title||"Episode "+(savedProgress.episodeIndex+1))+(savedProgress.scrollPercent>0?" · "+savedProgress.scrollPercent+"% read":"");$("#detailContent").querySelector(".detail-copy").insertBefore(resumeButton,$("#detailContent").querySelector(".episode-list"));}
 $("#detailBack").dataset.go=s.type==="ColorNovel"?"color":"novels";
 go("detail");
 await Promise.all(s.episodesList.map(async(epRef,i)=>{
  try{
   const ep=await getEpisode(s,i),row=$("#detailContent").querySelector('[data-episode="'+i+'"]');
   if(row&&currentStory?.id===s.id)row.querySelector("span").textContent="Episode "+String(i+1).padStart(2,"0")+" — "+(ep.title||ep.id);
  }catch(err){console.warn("Episode title unavailable:",err)}
 }));
}
async function openEpisode(i){
 const story=currentStory;
 if(!story||!Number.isInteger(Number(i))||!story.episodesList[Number(i)])return;
 currentEpisode=Math.max(0,Math.min(Number(i),story.episodesList.length-1));
 const requestId=++episodeRequestId;
 history.replaceState(null,"","#"+encodeURIComponent(currentStory.id)+"/"+(currentEpisode+1));
 $("#readerContent").innerHTML='<p class="reader-loading">Loading episode…</p>';$("#episodePosition").textContent="Loading…";go("reader");
 try{
  const ep=await getEpisode(story,currentEpisode);
  if(requestId!==episodeRequestId||currentStory?.id!==story.id)return;
  setReaderMode(story.type);$("#readerLabel").textContent=currentStory.type==="ColorNovel"?"COLORNOVELS VISUAL READER":"NOVELS-TWINES READER";$("#readerContent").classList.toggle("color-reader",currentStory.type==="ColorNovel");const episodeNumber=String(ep.episode||currentEpisode+1).padStart(3,"0");const episodeTitle=ep.title||"Untitled Episode";const chapterHeading="Episode "+episodeNumber+": "+episodeTitle;const cleanBody=cleanEpisodeBody(ep.body);$("#readerContent").innerHTML='<header class="novel-chapter-opening"><div class="chapter-series">'+escapeHtml(story.title)+'</div><div class="chapter-kicker">NOVELS-TWINES · EPISODE '+episodeNumber+'</div><h1>'+escapeHtml(chapterHeading)+'</h1>'+(ep.summary?'<p class="chapter-deck">'+escapeHtml(ep.summary)+'</p>':"")+'<div class="chapter-opening-rule" aria-hidden="true"></div></header><div class="novel-chapter-body">'+renderMarkdown(cleanBody,currentStory)+renderNextEpisodeCard(currentStory,currentEpisode)+'</div>';
  $("#episodePosition").textContent='Episode '+episodeNumber+' of '+String(currentStory.episodesList.length).padStart(3,"0");
  const wordCount=(ep.body.match(/\b[\w’'-]+\b/g)||[]).length;const readingMinutes=Math.max(1,Math.ceil(wordCount/220));$("#readerMeta").textContent=wordCount.toLocaleString()+" words · about "+readingMinutes+" min read";
  const saved=getReadingProgress(story.id);const initialProgress=saved&&saved.episodeIndex===currentEpisode?saved.scrollPercent:0;
  saveReadingProgress(story.id,currentEpisode,initialProgress);updateBookmarkButton();
  requestAnimationFrame(()=>{
   if(requestId!==episodeRequestId)return;
   const article=$("#readerContent"),articleTop=window.scrollY+article.getBoundingClientRect().top;
   const max=Math.max(0,article.offsetHeight-window.innerHeight);
   window.scrollTo(0,articleTop+max*initialProgress/100);
   updateReaderProgress();
  });
 }catch(error){
  if(requestId!==episodeRequestId||currentStory?.id!==story.id)return;
  console.error(error);$("#readerContent").innerHTML='<h1>Episode unavailable</h1><p>The episode could not be loaded. Check your connection and try again.</p><button class="outline-button" type="button" data-episode="'+currentEpisode+'">Retry episode</button>';$("#episodePosition").textContent="Unavailable";
 }
 $("#prevEpisode").disabled=currentEpisode===0;
 $("#nextEpisode").textContent=currentEpisode===currentStory.episodesList.length-1?"Back to novel":"Next episode →";
}
function updateBookmarkButton(){const button=$("#readerBookmark");if(!button||!currentStory)return;const saved=isEpisodeBookmarked(currentStory.id,currentEpisode);button.setAttribute("aria-pressed",String(saved));button.textContent=saved?"★ Bookmarked":"☆ Bookmark episode";}
function updateReaderProgress(){
 const track=$("#readerProgressTrack"),fill=$("#readerProgressFill"),article=$("#readerContent");
 if(!track||!fill||!article||!$("#page-reader").classList.contains("active"))return;
 const articleTop=window.scrollY+article.getBoundingClientRect().top;
 const max=Math.max(0,article.offsetHeight-window.innerHeight);
 const percent=max===0?(window.scrollY>=articleTop?100:0):Math.max(0,Math.min(100,Math.round((window.scrollY-articleTop)/max*100)));
 fill.style.width=percent+"%";track.setAttribute("aria-valuenow",String(percent));
 if(currentStory)saveReadingProgress(currentStory.id,currentEpisode,percent);
}
async function shareCurrentEpisode(){if(!currentStory)return;const title=currentStory.episodesList[currentEpisode]?.title||"Episode "+(currentEpisode+1);const url=location.href.split("#")[0]+"#"+encodeURIComponent(currentStory.id)+"/"+(currentEpisode+1);const data={title:currentStory.title+" — "+title,text:"Read "+title+" from "+currentStory.title+" on Novels-Twines.",url};try{if(navigator.share)await navigator.share(data);else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);toast("Episode link copied")}else toast("Sharing is not available in this browser")}catch(error){if(error?.name!=="AbortError")toast("Could not share this episode")}}
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2200)}
document.addEventListener("click",e=>{
 const p=e.target.closest("[data-page]");if(p){e.preventDefault();go(p.dataset.page);return}
 const g=e.target.closest("[data-go]");if(g){go(g.dataset.go);return}
 const character=e.target.closest("[data-character]");if(character){openCharacter(character.dataset.character);return}
 const c=e.target.closest("[data-story]");if(c){if(c.dataset.openEpisode!==undefined){openStory(c.dataset.story).then(()=>openEpisode(Number(c.dataset.openEpisode)));return}openStory(c.dataset.story);return}
 const genre=e.target.closest("[data-genre]");if(genre){$("#genreFilter").value=genre.dataset.genre;render();go("novels");return}
 const share=e.target.closest("#readerShare");if(share){shareCurrentEpisode();return}
 const libraryResume=e.target.closest("[data-library-resume]");if(libraryResume){const story=[...stories,...colorStories].find(s=>s.id===libraryResume.dataset.libraryResume);if(story){openStory(story.id).then(()=>openEpisode(Number(libraryResume.dataset.episodeIndex)))}return}
 const libraryBookmark=e.target.closest("[data-library-bookmark]");if(libraryBookmark){openStory(libraryBookmark.dataset.libraryBookmark).then(()=>openEpisode(Number(libraryBookmark.dataset.episodeIndex)));return}
 const clearProgress=e.target.closest("[data-library-clear]");if(clearProgress){clearReadingProgress(clearProgress.dataset.libraryClear);renderMyLibrary();toast("Reading progress removed");return}
 const removeBookmark=e.target.closest("[data-library-unbookmark]");if(removeBookmark){toggleEpisodeBookmark(removeBookmark.dataset.libraryUnbookmark,Number(removeBookmark.dataset.episodeIndex),"");renderMyLibrary();toast("Bookmark removed");return}
 const bookmark=e.target.closest("#readerBookmark");if(bookmark&&currentStory){const saved=toggleEpisodeBookmark(currentStory.id,currentEpisode,currentStory.episodesList[currentEpisode]?.title||"Episode "+(currentEpisode+1));updateBookmarkButton();toast(saved?"Episode bookmarked":"Bookmark removed");return}
 const resume=e.target.closest("[data-resume-reading]");if(resume){openEpisode(Number(resume.dataset.resumeReading));return}
 const ep=e.target.closest("[data-episode]");if(ep)openEpisode(Number(ep.dataset.episode));
});
document.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.matches("[data-story]")){e.preventDefault();e.target.click()}});
$("#novelSearch").addEventListener("input",render);$("#genreFilter").addEventListener("change",render);$("#sortFilter").addEventListener("change",render);
$("#colorSearch").addEventListener("input",render);$("#colorSortFilter").addEventListener("change",render);
$("#mobileMenu").addEventListener("click",()=>{const open=$("#mainNav").classList.toggle("open");$("#mobileMenu").setAttribute("aria-expanded",String(open))});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&$("#mainNav").classList.contains("open")){$("#mainNav").classList.remove("open");$("#mobileMenu").setAttribute("aria-expanded","false");$("#mobileMenu").focus()}});
const authDialog=$("#authDialog"); $("#loginButton").addEventListener("click",()=>{if(authDialog?.showModal)authDialog.showModal();else go("studio")}); document.addEventListener("click",e=>{if(e.target.closest("[data-open-auth]")){if(authDialog?.showModal)authDialog.showModal();else go("studio")}}); authDialog?.addEventListener("click",e=>{if(e.target===authDialog)authDialog.close()});
$("#readerBack").addEventListener("click",()=>go("detail"));
$("#characterBack").addEventListener("click",()=>go("characters"));
$("#prevEpisode").addEventListener("click",()=>openEpisode(currentEpisode-1));
$("#nextEpisode").addEventListener("click",()=>currentEpisode===currentStory.episodesList.length-1?go("detail"):openEpisode(currentEpisode+1));
window.addEventListener("scroll",()=>{
 if(!$("#page-reader").classList.contains("active")||progressFrame)return;
 progressFrame=requestAnimationFrame(()=>{progressFrame=0;updateReaderProgress()});
},{passive:true});
 // Share is handled by the delegated click listener above.
 document.addEventListener("keydown",e=>{if(!$("#page-reader").classList.contains("active")||e.altKey||e.ctrlKey||e.metaKey||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;if(e.key==="ArrowLeft"&&!$("#prevEpisode").disabled){e.preventDefault();openEpisode(currentEpisode-1)}if(e.key==="ArrowRight"&&!$("#nextEpisode").disabled){e.preventDefault();if(currentEpisode===currentStory.episodesList.length-1)go("detail");else openEpisode(currentEpisode+1)}});
 $("#year").textContent=new Date().getFullYear();
initTheme();
initReaderControls();
document.querySelectorAll(".page").forEach(x=>x.setAttribute("aria-hidden",String(!x.classList.contains("active"))));
render();loadLibrary().then(loadPublicExtras);
