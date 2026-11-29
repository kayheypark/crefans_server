require('reflect-metadata');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {trialSampleGender,SAMPLE_PHOTO_NAME,SAMPLE_MALE_PHOTO_NAME}=require('../dist/src/platform/admin-ai-trials');
test('only the two service sample filenames are classified, with their declared sex',()=>{
 assert.equal(trialSampleGender(SAMPLE_PHOTO_NAME),'female');assert.equal(trialSampleGender(SAMPLE_MALE_PHOTO_NAME),'male');
 for(const name of [null,'photo.webp','male.webp',SAMPLE_MALE_PHOTO_NAME+'.jpg','prefix-'+SAMPLE_PHOTO_NAME])assert.equal(trialSampleGender(name),null);
});
test('sample list counts and detail share both sample filenames',()=>{
 const s=fs.readFileSync('src/platform/admin-ai-trials.ts','utf8');
 assert.match(s,/original_name:\{in:\[SAMPLE_PHOTO_NAME,SAMPLE_MALE_PHOTO_NAME\]\}/);
 assert.match(s,/sample:trialSampleGender\(m.original_name\)!==null,sampleGender:trialSampleGender\(m.original_name\)/);
});
