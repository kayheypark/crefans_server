// 2026-12-08: all guest test files share the e2e database and its all-guest hourly bucket (default 20 an hour), so a file
// that runs guest generations raises the cap while it runs and puts the previous setting back afterwards.
const KEY='ai_photo_guest_hourly_cap';
exports.KEY=KEY;
exports.raiseGuestHourlyCap=async db=>{
 const saved=await db.platformSetting.findUnique({where:{key:KEY}});
 await db.platformSetting.upsert({where:{key:KEY},create:{key:KEY,value:{limit:100000}},update:{value:{limit:100000}}});
 return async()=>{if(saved)await db.platformSetting.update({where:{key:KEY},data:{value:saved.value}});else await db.platformSetting.deleteMany({where:{key:KEY}});};
};
