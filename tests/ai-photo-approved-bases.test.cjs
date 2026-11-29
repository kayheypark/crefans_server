const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');

const builtModule = require.resolve('../dist/src/platform/ai-photo-composite-bases');
const pose = '바닥에 편하게 앉아 쉬는 포즈로 바꿔줘.';
const id = 'd63f76';
const pixels = Buffer.from('approved test fixture');
const digest = createHash('sha256').update(pixels).digest('hex');
const entry = {costumeId:id, pose, targetGender:'female', storedWebpSha256:digest};

async function fixture(t, approved) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'crefans-approved-test-'));
  t.after(() => fs.rm(dir, {recursive:true, force:true}));
  const assets = path.join(dir, 'ai-photo-composite-bases');
  await fs.mkdir(assets);
  const modulePath = path.join(dir, 'lookup.cjs');
  await fs.copyFile(builtModule, modulePath);
  await fs.writeFile(path.join(assets, 'approved.json'), JSON.stringify(approved));
  return {assets, lookup:require(modulePath).readCostumeCompositeBase};
}

test('Nest packages the approved catalog and content-addressed images', async () => {
  const source = path.resolve(__dirname, '../src/platform/ai-photo-composite-bases');
  const built = path.join(path.dirname(builtModule), 'ai-photo-composite-bases');
  const manifest = await fs.readFile(path.join(source, 'approved.json'));
  assert.deepEqual(await fs.readFile(path.join(built, 'approved.json')), manifest);
  for (const {storedWebpSha256} of JSON.parse(manifest)) {
    assert.match(storedWebpSha256, /^[0-9a-f]{64}$/);
    const image = await fs.readFile(path.join(built, storedWebpSha256 + '.webp'));
    assert.equal(createHash('sha256').update(image).digest('hex'), storedWebpSha256);
  }
});

test('returns only the intact approved image for a matching costume and entire pose line', async t => {
  const {assets, lookup} = await fixture(t, [entry]);
  const image = path.join(assets, digest + '.webp');
  assert.equal(await lookup(id, pose, true, 'female'), null);
  await fs.writeFile(image, pixels);
  assert.deepEqual(await lookup(id, '의상을 변경해줘.\r\n ' + pose + ' ', true, 'female'), pixels);
  assert.equal(await lookup('abcdef', pose, true, 'female'), null);
  assert.equal(await lookup(id, pose + ' 추가 요청', true, 'female'), null);
  assert.equal(await lookup(id, pose, false, 'female'), null);
  await fs.writeFile(image, 'modified');
  assert.equal(await lookup(id, pose, true, 'female'), null);
});

test('a costume-only choice selects only the original-pose entry', async t => {
  const standing = Buffer.from('outfit-only example');
  const originalDigest = createHash('sha256').update(standing).digest('hex');
  const {assets, lookup} = await fixture(t, [entry, {...entry, pose:'', storedWebpSha256:originalDigest}]);
  await fs.writeFile(path.join(assets, digest + '.webp'), pixels);
  await fs.writeFile(path.join(assets, originalDigest + '.webp'), standing);
  assert.deepEqual(await lookup(id, '의상만 변경해줘.', false, 'female'), standing);
  assert.deepEqual(await lookup(id, pose, false, 'female'), standing);
  assert.deepEqual(await lookup(id, pose, true, 'female'), pixels);
  assert.equal(await lookup(id, '다른 포즈', true, 'female'), null);
  assert.equal(await lookup(id, '', true, 'female'), null);
});

test('files outside the approval list and ambiguous pose matches are ignored', async t => {
  const unapproved = await fixture(t, []);
  await fs.writeFile(path.join(unapproved.assets, digest + '.webp'), pixels);
  const legacy = path.join(unapproved.assets, id + '-85db1f3d0a66442d-' + digest);
  await fs.mkdir(legacy);
  await fs.writeFile(path.join(legacy, 'base.webp'), pixels);
  assert.equal(await unapproved.lookup(id, pose, true, 'female'), null);

  const otherPose = '벽에 기대어 서 있는 포즈로 바꿔줘.';
  const ambiguous = await fixture(t, [entry, {...entry, pose:otherPose}]);
  await fs.writeFile(path.join(ambiguous.assets, digest + '.webp'), pixels);
  assert.equal(await ambiguous.lookup(id, [pose,otherPose].join('\n'), true, 'female'), null);
});

test('gender mismatch, unknown gender and legacy untyped bases fall back; each gender keeps its own approval',async t=>{
 const {assets,lookup}=await fixture(t,[entry,{...entry,targetGender:'male',storedWebpSha256:createHash('sha256').update('male base').digest('hex')}]);
 await fs.writeFile(path.join(assets,digest+'.webp'),pixels);
 const maleDigest=createHash('sha256').update('male base').digest('hex');await fs.writeFile(path.join(assets,maleDigest+'.webp'),'male base');
 assert.deepEqual(await lookup(id,pose,true,'female'),pixels);
 assert.equal((await lookup(id,pose,true,'male')).toString(),'male base');
 for(const gender of [undefined,'both','invalid'])assert.equal(await lookup(id,pose,true,gender),null);
 const femaleOnly=await fixture(t,[entry]);await fs.writeFile(path.join(femaleOnly.assets,digest+'.webp'),pixels);
 assert.equal(await femaleOnly.lookup(id,pose,true,'male'),null);
 const {targetGender,...legacy}=entry;const untyped=await fixture(t,[legacy]);
 await fs.writeFile(path.join(untyped.assets,digest+'.webp'),pixels);
 assert.equal(await untyped.lookup(id,pose,true,'male'),null);assert.equal(await untyped.lookup(id,pose,true,'female'),null);
});

test('real Beam registry selects distinct approved male and female images and falls back for unspecified gender',async()=>{
 const {readCostumeCompositeBase}=require(builtModule);
 const {readCostumeReference}=require('../dist/src/platform/ai-photo-costume-references');
 const manifest=JSON.parse(await fs.readFile(path.join(path.dirname(builtModule),'ai-photo-composite-bases/approved.json')));
 const selected=[];
 for(const gender of ['male','female']){
  const base=await readCostumeCompositeBase('ea4443','',false,gender);assert.ok(base);
  const entry=manifest.find(e=>e.costumeId==='ea4443'&&e.pose===''&&e.targetGender===gender);assert.ok(entry);
  assert.equal(createHash('sha256').update(base).digest('hex'),entry.storedWebpSha256);selected.push(base);
 }
 assert.notDeepEqual(selected[0],selected[1]);
 assert.equal(await readCostumeCompositeBase('ea4443','',false),null);
 assert.ok((await readCostumeReference('ea4443')).length>0);
});

test('male prompt keeps an already-male original identity and does not authorize copying reference skin or face',()=>{
 const {aiPhotoPrompt}=require('../dist/src/platform/ai-photo');
 const prompt=aiPhotoPrompt('outfit','cosplay','의상 참조 사진 1의 코디를 적용해줘.',['outfit'],'male',1,false,true);
 assert.match(prompt,/If image 1 already depicts an adult man/);assert.match(prompt,/preserve his original facial identity/);assert.match(prompt,/Do not copy the face, skin tone or body/);
 assert.match(prompt,/Only if image 1 does not depict a man/);
});
