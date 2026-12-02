/**
 * Tiny polyfills for old phones (iOS 12–15 Safari, old Android Chrome).
 * Next.js ships its own polyfills only to browsers without JavaScript modules (noModule),
 * so iOS 11+ never gets them. Next.js, React and our forms call these; without them, the
 * page shows but buttons stop working. Runs inline in <head>, before the app scripts load.
 * Each one is only added when the browser does not already have it.
 */
export const LEGACY_POLYFILLS = `(function(){
var d=function(o,k,v){if(!o[k])Object.defineProperty(o,k,{value:v,writable:true,configurable:true});};
if(typeof globalThis==="undefined")window.globalThis=window;
function at(n){n=Math.trunc(n)||0;if(n<0)n+=this.length;return n<0||n>=this.length?undefined:this[n];}
d(Array.prototype,"at",at);d(String.prototype,"at",at);
d(Object,"hasOwn",function(o,k){return Object.prototype.hasOwnProperty.call(o,k);});
d(Object,"fromEntries",function(it){var o={};Array.from(it,function(e){o[e[0]]=e[1];});return o;});
d(window,"queueMicrotask",function(f){Promise.resolve().then(f);});
d(Promise,"allSettled",function(ps){return Promise.all(Array.from(ps,function(p){return Promise.resolve(p).then(function(v){return{status:"fulfilled",value:v};},function(r){return{status:"rejected",reason:r};});}));});
d(Promise,"withResolvers",function(){var r={};r.promise=new Promise(function(a,b){r.resolve=a;r.reject=b;});return r;});
d(URL,"canParse",function(u,b){try{new URL(u,b);return true;}catch(e){return false;}});
d(HTMLFormElement.prototype,"requestSubmit",function(s){if(s){s.click();return;}var b=document.createElement("input");b.type="submit";b.hidden=true;this.appendChild(b);b.click();this.removeChild(b);});
d(String.prototype,"replaceAll",function(s,r){return Object.prototype.toString.call(s)==="[object RegExp]"?this.replace(s,r):this.split(s).join(typeof r==="function"?r(s):r);});
})();`;
