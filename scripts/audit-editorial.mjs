import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {all,article,attr,fingerprint,json,parse,read,root,serializeOuter,sha,write} from './lib.mjs';
import {cleanReferences} from './references.mjs';

const base=process.argv[2];
if(!base)throw new Error('Pass a reviewed starting Git revision');
const manifest=await json('source/manifest.json');
const meta=await json('source/topics/midterm.json');
let edited=0;
for(const [p,record,topic] of [...manifest.weeks.map(w=>[`source/weeks/${w.id}.html`,w,false]),['source/topics/midterm.html',meta,true]]) {
 const before=execFileSync('git',['show',`${base}:${p}`],{cwd:root,encoding:'utf8'});
 const after=await read(p);
 if(before===after)continue;
 const original=parse(before), revised=parse(after);
 const data=fingerprint(revised);
 assert.notEqual(data.text,fingerprint(original).text,`No lesson-body revision in ${p}`);
 for(const d of [original,revised])cleanReferences(article(d),'sources/',{midterm:topic});
 const ids=d=>all(article(d),n=>attr(n,'id')).map(n=>attr(n,'id'));
 const finalIDs=new Set(ids(revised));
 assert(ids(original).every(id=>finalIDs.has(id)),`Stable IDs missing in ${p}`);
 const fixed=d=>all(article(d),n=>['math','svg','img','pre'].includes(n.tagName)).map(serializeOuter);
 assert.deepEqual(fixed(revised),fixed(original),`MathML, figures or code changed in ${p}`);
 edited++;
 record.editorial={sha256:sha(after),fingerprintSha256:sha(JSON.stringify(data))};
}
await write('source/manifest.json',manifest);
await write('source/topics/midterm.json',meta);
console.log(`Audited ${edited} editorial revisions against original IDs, figures, code and MathML.`);
