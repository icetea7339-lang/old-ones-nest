const fs=require('fs'),crypto=require('crypto'),cp=require('child_process');
const file='게임/rise.html',before='tmp/rise_0.5.1B_pre_20261202.html',html=fs.readFileSync(file,'utf8'),old=fs.readFileSync(before,'utf8');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase(), extract=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<0)throw Error('missing '+a);return s.slice(i,j+b.length)};
const baseline=JSON.parse(fs.readFileSync('tmp/rise_baseline_engine_20261202.json','utf8'));
const current=JSON.parse(cp.execFileSync('node',['tmp/rise_baseline_validate.cjs'],{encoding:'utf8'}));
const rulesSame=extract(old,'const RISE = {','root.RISE = RISE;')===extract(html,'const RISE = {','root.RISE = RISE;');
const saveSame=extract(old,'function storageAlert()','// ---------- 지도 그리기 ----------')===extract(html,'function storageAlert()','// ---------- 지도 그리기 ----------');
const shell=html.slice(html.indexOf('<div id="rs">'),html.indexOf('<script>window.onerror'));
const ids=[...shell.matchAll(/id="([^"]+)"/g)].map(x=>x[1]),dupes=[...new Set(ids.filter((x,i)=>ids.indexOf(x)!==i))];
const assets=[
 ['Regular','design/font/IBMPlexSansKR-Regular.woff2'],
 ['Bold','design/font/IBMPlexSansKR-Bold.woff2']
].map(([weight,p])=>{const raw=fs.readFileSync(p),encoded=raw.toString('base64'),re=new RegExp('font-weight:'+ (weight==='Regular'?'400':'700') +';font-display:swap;src:url\\(data:font/woff2;base64,([A-Za-z0-9+/=]+)\\) format\\("woff2"\\);');const m=html.match(re);return{weight,bytes:raw.length,sha256:hash(raw),embeddedMatches:!!m&&m[1]===encoded}});
const runMatch=JSON.stringify(current)===JSON.stringify(baseline);
const result={htmlSha256:hash(Buffer.from(html)),bytes:Buffer.byteLength(html),engineSourceUnchanged:rulesSame,saveRecoverySourceUnchanged:saveSame,deterministicRegressionMatchesBaseline:runMatch,nodeCount:current.nodeCount,graphHash:current.graphHash,allInlineScriptSyntaxOk:current.syntax.every(x=>x.ok),duplicateStaticIds:dupes,oldFontNamePresent:/Nest Sans/.test(html),fontAssets:assets,containsMobileGrid:/grid-template-areas:"top" "overview" "map" "place" "btns" "news"/.test(html),containsDesktopGrid:/min-width:1000px/.test(html),canvasFontScaleHook:/U\.fz\s*=\s*Number\(META\.fz\)/.test(html)};
console.log(JSON.stringify(result,null,2));
if(!rulesSame||!saveSame||!runMatch||dupes.length||result.oldFontNamePresent||assets.some(x=>!x.embeddedMatches)||!result.containsMobileGrid||!result.containsDesktopGrid||!result.canvasFontScaleHook||!result.allInlineScriptSyntaxOk)process.exitCode=1;

