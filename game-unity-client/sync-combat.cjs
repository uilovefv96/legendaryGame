const fs=require('node:fs');
const {join}=require('node:path');

// 保留经 55 骨验证的导入设置与 GUID，排除母版、审计文件和重复粗糙度图。
module.exports=function syncCombat(root,dest) {
  const src=join(root,'work/tiandao-humanoid-rigged-v1');
  const actors=['hero_male_moonwhite','hero_female_moonwhite','hero_male_crimson','hero_female_inkjade','enemy_shadow_assassin'];
  const out=join(dest,'Combat');
  fs.mkdirSync(out,{recursive:true});
  function copy(folder,file) {
    for(const suffix of ['', '.meta']) {
      const from=join(src,folder,file+suffix), to=join(out,file+suffix);
      if(!fs.existsSync(to)||!fs.readFileSync(from).equals(fs.readFileSync(to))) fs.copyFileSync(from,to);
    }
  }
  for(const id of actors) for(const ext of ['.fbx','.mat','_Albedo.png','_MetallicSmoothness.png','_Normal.png']) copy(id,id+ext);
  // 分区图由 UV 烘焙生成，导入设置在 PrepareCombat 统一设置。旧资产库允许缺图。
  for(const file of [...actors.map(id=>join(id,id+'_RegionMask.png')), 'WeaveDetail.png']) {
    const from=join(src,file),to=join(out,require('node:path').basename(file));
    if(fs.existsSync(from)) {
      if(!fs.existsSync(to)||!fs.readFileSync(from).equals(fs.readFileSync(to))) fs.copyFileSync(from,to);
    } else if(fs.existsSync(to)) fs.unlinkSync(to);
  }
  const spec=require(join(src,'animations/moveset-manifest.json'));
  if(spec.clockAndAuthority.specFps!==60) throw Error('动作时钟已变更');
  const moves=[];
  for(const m of spec.moveset) {
    const parts=!m.actualClip?Object.values(m.subStates):[m];
    for(const part of parts) {
      const clip=part.actualClip.clipName;
      copy('animations',clip+'.fbx');
      const [start,end]=m.activeHitFrames60fps||[0,0];
      const [chain,limit]=m.cancelWindowFrames60fps.comboNext||[0,0];
      const trail=m.swordTrailFrames60fps;
      moves.push({clip,frames:part.frameCount60fps,start,end,chain,limit,
        cancel:m.cancelWindowFrames60fps.dodgeOrBlock?.[0]??part.frameCount60fps,
        stop:m.hitstopMs.onHit,guard:m.hitstopMs.onGuard,shake:m.cameraShake?.amplitudeM||0,
        emit:trail?.emitStart||0,finish:trail?.emitEnd||0,width:trail?.widthM||0,fade:trail?.fadeOutMs||0});
    }
  }
  const order=['sword_idle','sprint_loop','qinggong_jump','qinggong_air_loop','qinggong_land','combo_1_qiyun','combo_2_liufeng','combo_3_guixue','dodge_roll','sword_block','hit_react'];
  if(order.some((id,i)=>moves[i]?.clip!=='anim_'+id)||moves.length!==11) throw Error('招式映射与状态表不匹配');
  fs.writeFileSync(join(out,'moves.json'),JSON.stringify({actors,moves}));
};
