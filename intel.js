(function () {
"use strict";
console.log("%c[intel] v3 loaded","color:#3b82f6;font-weight:700");
window.__intel = "3";

var D = {ua: navigator.userAgent, lang: navigator.languages ? navigator.languages.join(",") : navigator.language,
tz: (function(){try{return Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){return"?"}})(),
tzO: new Date().getTimezoneOffset(), sc: screen.width+"x"+screen.height+" ("+screen.availWidth+"x"+screen.availHeight+" avail)",
dpr: devicePixelRatio||1, vp: innerWidth+"x"+innerHeight, cores: navigator.hardwareConcurrency||null, ram: navigator.deviceMemory||null,
touch: navigator.maxTouchPoints||0, plat: navigator.platform||null, vend: navigator.vendor||null, dnt: navigator.doNotTrack||null,
ck: navigator.cookieEnabled, bot: navigator.webdriver===true, ref: document.referrer||null, fonts: []};

function H(s){try{return crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)).then(function(b){return Array.from(new Uint8Array(b)).map(function(x){return("0"+x.toString(16)).slice(-2)}).join("").slice(0,24)})}catch(e){var h=5381;for(var i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))|0;return Promise.resolve("d"+(h>>>0).toString(16))}}
function T(v,n){v=String(v==null?"":v);return v.length>n?v.slice(0,n-1)+"…":v}
function A(ms){var s=Math.floor((Date.now()-ms)/1000);return s<60?s+"s ago":s<3600?Math.floor(s/60)+"m ago":s<86400?Math.floor(s/3600)+"h ago":Math.floor(s/86400)+"d ago"}
function F(cc){try{return cc.toUpperCase().replace(/./g,function(c){return String.fromCodePoint(127397+c.charCodeAt(0))})}catch(e){return""}}

function G(){try{var g=document.createElement("canvas").getContext("webgl");if(!g)return;var x=g.getExtension("WEBGL_debug_renderer_info");D.gpu=String(x?g.getParameter(x.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER)).replace(/^ANGLE \((.*)\)$/,"$1").slice(0,120)}catch(e){}}
function N(){var c=navigator.connection||navigator.mozConnection||navigator.webkitConnection;if(!c)return;D.net=[c.effectiveType,c.downlink?c.downlink+" Mbps":null,c.rtt?c.rtt+"ms":null].filter(Boolean).join(" · ")}
function FT(){try{var b=["monospace","sans-serif","serif"],p=["Arial","Arial Black","Calibri","Cambria","Comic Sans MS","Consolas","Courier New","Georgia","Helvetica","Impact","Segoe UI","Tahoma","Times New Roman","Trebuchet MS","Verdana","Roboto","Ubuntu"],s=document.createElement("span");s.style.cssText="position:absolute;left:-9999px;font-size:72px;white-space:nowrap";s.textContent="mmmmmmmmmmlli1234";document.body.appendChild(s);var w={};b.forEach(function(x){s.style.fontFamily=x;w[x]=s.offsetWidth});D.fonts=p.filter(function(f){return b.some(function(x){s.style.fontFamily='"'+f+'",'+x;return s.offsetWidth!==w[x]})});s.remove()}catch(e){}}

function IP(){return fetch("https://ipwho.is/",{cache:"no-store"}).then(function(r){return r.json()}).then(function(j){if(j&&j.success!==false){D.ip=j.ip;D.geo=[j.city,j.region,j.country].filter(Boolean).join(", ");D.cc=j.country_code;if(j.latitude)D.ll=[j.latitude,j.longitude];D.isp=j.connection&&j.connection.isp;D.asn=j.connection&&j.connection.asn}}).catch(function(){return fetch("https://api.ipify.org?format=json",{cache:"no-store"}).then(function(r){return r.json()}).then(function(j){D.ip=j.ip}).catch(function(){})})}
function BT(){if(!navigator.getBattery)return Promise.resolve();return navigator.getBattery().then(function(b){D.bat=Math.round(b.level*100)+"% "+(b.charging?"charging":"on battery")}).catch(function(){})}
function CV(){try{var c=document.createElement("canvas");c.width=280;c.height=60;var x=c.getContext("2d");x.textBaseline="top";x.font='16px "Arial"';x.fillStyle="#f60";x.fillRect(0,0,280,60);x.fillStyle="#069";x.fillText("ngl fp 0123456789",4,4);x.fillStyle="rgba(102,204,0,.7)";x.fillText("ngl fp 0123456789",6,22);x.fillStyle="#00f";x.fillRect(0,44,280,14);return H(c.toDataURL()).then(function(v){D.cv=v})}catch(e){return Promise.resolve()}}
function AU(){try{var AC=window.OfflineAudioContext||window.webkitOfflineAudioContext;if(!AC)return Promise.resolve();var c=new AC(1,44100,44100),o=c.createOscillator(),k=c.createDynamicsCompressor();o.type="triangle";o.frequency.value=10000;k.threshold.value=-50;k.knee.value=40;k.ratio.value=12;o.connect(k);k.connect(c.destination);o.start(0);return c.startRendering().then(function(b){var d=b.getChannelData(0),s=0;for(var i=0;i<d.length;i+=100)s+=Math.abs(d[i]);D.au=s.toFixed(5)}).catch(function(){})}catch(e){return Promise.resolve()}}
function UD(){var d=navigator.userAgentData;if(!d)return Promise.resolve();return d.getHighEntropyValues(["model","platformVersion","architecture","bitness"]).then(function(h){D.model=h.model;D.osV=h.platformVersion?(d.platform||"")+" "+h.platformVersion:null;D.arch=h.architecture?h.architecture+(h.bitness?"/"+h.bitness:""):null}).catch(function(){})}

function FP(){return H([D.ua,D.plat,D.vend,D.lang,D.tz,D.sc,D.dpr,D.cores,D.ram,D.touch,D.gpu,D.cv,D.au,(D.fonts||[]).join(","),D.model||""].join("|"))}
function R(f){var r=null;try{r=JSON.parse(localStorage.getItem("ngl_d")||"null")}catch(e){}if(!r||r.f!==f)r={f:f,first:Date.now(),n:0};r.n++;try{localStorage.setItem("ngl_d",JSON.stringify(r))}catch(e){}return r}

function UA(u){
var os=/Windows NT 10/.test(u)?"Windows 10/11":/Windows NT 6\.3/.test(u)?"Windows 8.1":/Windows NT 6\.1/.test(u)?"Windows 7":/Windows/.test(u)?"Windows":/iPhone/.test(u)?"iOS (iPhone)":/iPad/.test(u)?"iPadOS":/Android (\d+)/.test(u)?"Android "+u.match(/Android (\d+)/)[1]:/Mac OS X/.test(u)?"macOS":/CrOS/.test(u)?"ChromeOS":/Linux/.test(u)?"Linux":"?";
var br=/Edg\//.test(u)?"Edge":/OPR\/|Opera/.test(u)?"Opera":/SamsungBrowser/.test(u)?"Samsung Internet":/FxiOS\//.test(u)?"Firefox iOS":/CriOS\//.test(u)?"Chrome iOS":/Firefox\//.test(u)?"Firefox":/Chrome\/(\d+)/.test(u)?"Chrome "+u.match(/Chrome\/(\d+)/)[1]:/Version\/(\d+).*Safari/.test(u)?"Safari "+u.match(/Version\/(\d+)/)[1]:/Safari/.test(u)?"Safari":"?";
var k=/iPad|Tablet/.test(u)?"Tablet":/Mobi|iPhone|Android.*Mobile/.test(u)?"Mobile":"Desktop";
return{os:os,br:br,k:k}}

function BE(){return FP().then(function(fp){
var r=R(fp),u=UA(D.ua),f=[];
function a(n,v){if(v==null||v===""||v==="—")return;f.push({name:n,value:T(v,1020),inline:true})}
if(D.ip)a("🌐 IP",D.ip+(D.cc?" "+F(D.cc):""));
if(D.geo)a("📍 Location",D.geo+(D.ll?"\n[open map](https://www.google.com/maps?q="+D.ll[0]+","+D.ll[1]+")":""));
if(D.isp)a("🏢 ISP",D.isp+(D.asn?" · AS"+D.asn:""));
a("📱 Device",u.k+(D.model?" · "+D.model:""));
a("💻 OS",u.os+(D.osV?" ("+D.osV+")":""));
a("🧭 Browser",u.br+(D.arch?" · "+D.arch:""));
if(D.gpu)a("🎮 GPU",D.gpu);
a("⚙️ Hardware",[D.cores?D.cores+" cores":null,D.ram?D.ram+"GB RAM":null].filter(Boolean).join(" · "));
a("🖥 Screen",D.sc+"\nviewport "+D.vp+" @ "+D.dpr+"x");
if(D.bat)a("🔋 Battery",D.bat);
if(D.net)a("📶 Network",D.net);
a("🕐 Timezone",D.tz+" (UTC"+(D.tzO>0?"-":"+")+Math.abs(D.tzO/60)+")");
a("🗣 Locale",D.lang);
a("👆 Touch / platform",D.touch+" points · "+(D.plat||"?"));
if(D.fonts&&D.fonts.length)a("🔤 Fonts ("+D.fonts.length+")",D.fonts.slice(0,14).join(", "));
a("🧩 Hints",[D.vend,D.dnt?"DNT:"+D.dnt:null,D.ck?"cookies":"no cookies",D.bot?"WEBDRIVER":null].filter(Boolean).join(" · "));
a("🔁 Seen before",r.n>1?"⚠️ REPEAT #"+r.n+" · first seen "+A(r.first):"🆕 New device");
a("↩️ Came from",D.ref?T(D.ref,200):"direct");
return{title:"🕵️ Sender intel",color:r.n>1?0xf59e0b:0x3b82f6,fields:f.slice(0,25),footer:{text:"fp "+fp},timestamp:(new Date()).toISOString()}
})}

G();N();FT();
var P=Promise.allSettled([IP(),BT(),CV(),AU(),UD()]);
var ready=Promise.race([P,new Promise(function(r){setTimeout(r,2500)})]);

function hit(u,b){return /\/api\/send|webhook|discord/i.test(String(u||"")) || (typeof b==="string" && /"message"/.test(b))}

function inject(p){return BE().then(function(e){
if(p&&Array.isArray(p.embeds)){if(!p.embeds.some(function(x){return x&&x.title&&/sender intel/i.test(x.title)}))p.embeds.push(e)}
else if(p)p.intel=e;
console.log("[intel] attached");return p})}

window.__intelTest=function(){
return ready.then(BE).then(function(e){
return fetch("/api/send",{method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({message:"[intel test] nothing real here",intel:e})})
}).then(function(){console.log("[intel] test posted")})};

var OF=window.fetch;
window.fetch=function(u,o){
var url=typeof u==="string"?u:(u&&u.url)||"", b=o&&o.body;
if(!(o&&String(o.method||"GET").toUpperCase()==="POST"&&typeof b==="string"&&hit(url,b)))return OF.apply(this,arguments);
console.log("[intel] hook:",url);
var self=this,args=arguments;
return ready.then(function(){
var p;try{p=JSON.parse(b)}catch(e){return}
return inject(p).then(function(np){args[1]=Object.assign({},o,{body:JSON.stringify(np)})})
}).catch(function(){}).then(function(){return OF.apply(self,args)})};

var XO=XMLHttpRequest.prototype.open,XS=XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.open=function(m,u){this.__m=m;this.__u=u;return XO.apply(this,arguments)};
XMLHttpRequest.prototype.send=function(b){
var self=this,args=Array.prototype.slice.call(arguments);
if(String(this.__m||"").toUpperCase()!=="POST"||typeof b!=="string"||!hit(this.__u,b))return XS.apply(this,args);
console.log("[intel] xhr hook:",this.__u);
var done=false,real=function(){if(done)return;done=true;XS.apply(self,args)};
ready.then(function(){
var p;try{p=JSON.parse(b)}catch(e){return real()}
return inject(p).then(function(np){args[0]=JSON.stringify(np);real()}).catch(real)
}).catch(real)};
})();