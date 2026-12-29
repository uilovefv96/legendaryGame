using System;
using UnityEngine;
using EngineCore.World;

namespace EngineCore
{
    // 离线演武的接触反馈。联网时只提交输入意图，位置、命中与伤害由服务端决定。
    public sealed class HumanoidCombatController : MonoBehaviour
    {
        public CharacterSwapController body;
        public CombatSet set;
        public WalkSurface map;
        public FollowCamera view;
        public HumanoidCombatController opponent;
        public TrailRenderer trail,trim;
        public ParticleSystem sparks;
        public float speed;
        public CombatMotion State {get;private set;}
        public float Frame {get;private set;}
        public MoveTrack Track=>set.moves[(int)State];
        public float Phase=>Mathf.Clamp01(Frame/Track.frames);
        public bool Striking=>State>=CombatMotion.First && State<=CombatMotion.Third;
        public bool Free=>State==CombatMotion.Idle || State==CombatMotion.Run;
        public int Hits {get;private set;}
        public bool Paused=>freeze>0;
        SpringBoneChain springs;
        public readonly QinggongState Qinggong = new();
        public bool enforceStamina;
        public bool Gliding => Qinggong.Gliding;
        public float Stamina => Qinggong.Stamina;
        public float MountSeatOffsetY { get; set; }
        public event Action OnCombatOrHit;
        public event Action<CombatMotion> Started;
        public event Action<bool> Impact;
        public int Steps {get;private set;}
        float vertical,freeze,seatVisualY;
        bool connected,queued;
        Vector3 push;

        public void Bind()
        {
            springs=body.Rig.GetComponent<SpringBoneChain>();
            body.Rig.Play(Track.Hash,0,Phase);
            body.Rig.Update(0);
            body.Rig.speed=Paused?0:1;
            idle=State==CombatMotion.Idle?1:0;
            ready=Free?1:0;
            ConfigureTrail();
        }

        public void Play(CombatMotion next)
        {
            if(!Paused) body.Rig.speed=1;
            Special=false;
            State=next;
            if(next==CombatMotion.Jump)
            {
                if(!Qinggong.TryLaunch(enforceStamina,out vertical))
                {
                    if(Qinggong.Steps==0) vertical=QinggongState.Stage1Impulse;
                }
                Steps=Qinggong.Steps;
            }
            if(next==CombatMotion.Land) { Qinggong.OnLanded(); Steps=0; vertical=0; }
            if(next is CombatMotion.First or CombatMotion.Second or CombatMotion.Third or CombatMotion.Hit)
                OnCombatOrHit?.Invoke();
            Started?.Invoke(next);
            Frame=0;
            queued=connected=false;
            ConfigureTrail();
            body.Rig.CrossFadeInFixedTime(Track.Hash,Free?.14f:next==CombatMotion.Hit?.08f:.1f,0,0);
        }

        void ConfigureTrail()
        {
            trail.emitting=trim.emitting=false;
            trail.Clear(); trim.Clear();
            trail.time=trim.time=Mathf.Max(.01f,Track.fade*.001f);
            trim.widthMultiplier=.045f;
            trail.widthMultiplier=Track.width;
        }

        float ready,idle;
        // 仅校正待机层。每帧从 Humanoid 求解后的姿势取方向，保留肩胸呼吸和手指握姿。
        void RestArm(HumanBodyBones shoulder,int side,float breath)
        {
            var rig=body.Rig;
            var upper=rig.GetBoneTransform(side>0?HumanBodyBones.RightUpperArm:HumanBodyBones.LeftUpperArm);
            var lower=rig.GetBoneTransform(side>0?HumanBodyBones.RightLowerArm:HumanBodyBones.LeftLowerArm);
            var hand=rig.GetBoneTransform(side>0?HumanBodyBones.RightHand:HumanBodyBones.LeftHand);
            var joint=rig.GetBoneTransform(shoulder);
            joint.rotation=Quaternion.AngleAxis(-side*idle*3,transform.forward)*joint.rotation;
            void Aim(Transform bone,Transform child,Vector3 local)
            {
                var delta=Quaternion.FromToRotation(child.position-bone.position,transform.TransformDirection(local));
                bone.rotation=Quaternion.Slerp(Quaternion.identity,delta,idle)*bone.rotation;
            }
            Aim(upper,lower,new Vector3(side*(.26f+.018f*breath),-1,-.055f));
            Aim(lower,hand,new Vector3(side*.045f,-1,(side>0?.34f:.48f)+.04f*breath));
        }
        void LateUpdate()
        {
            // 仅同步角色根节点鞍座偏移（不改任何骨骼或 RestArm() 待机垂剑姿态）。
            if(body && body.Rig)
            {
                float targetSeatY = MountSeatOffsetY - Qinggong.LandingDampFactor * 0.14f;
                seatVisualY = Mathf.Lerp(seatVisualY, targetSeatY, 1f - Mathf.Exp(-14f * Time.deltaTime));
                var lp = body.Rig.transform.localPosition;
                if(Mathf.Abs(lp.y - seatVisualY) > 0.0005f)
                    body.Rig.transform.localPosition = new Vector3(lp.x, seatVisualY, lp.z);
            }
            // 原始待机握柄轴指向腰间。旋转手腕而非挪动剑柄，避免剑刃穿过衣摆。
            ready=Mathf.MoveTowards(ready,Free?1:0,Time.deltaTime*9);
            idle=Mathf.MoveTowards(idle,State==CombatMotion.Idle?1:0,Time.deltaTime*7);
            if(idle>0)
            {
                float breath=Mathf.Sin(body.Rig.GetCurrentAnimatorStateInfo(0).normalizedTime*Mathf.PI*2);
                RestArm(HumanBodyBones.LeftShoulder,-1,breath);
                RestArm(HumanBodyBones.RightShoulder,1,breath);
            }
            if(ready<=0) return;
            var wrist=body.Rig.GetBoneTransform(HumanBodyBones.RightHand);
            var aim=transform.TransformDirection(Vector3.Lerp(new Vector3(.4f,-.36f,.95f),new Vector3(.34f,-.86f,.68f),idle));
            var correction=Quaternion.FromToRotation(-body.Grip.up,aim);
            wrist.rotation=Quaternion.Slerp(Quaternion.identity,correction,ready)*wrist.rotation;
        }

        public bool Special {get;private set;}
        public event Action<int> Slash;
        public void Cast(CombatMotion pose)
        {
            Play(pose);
            Special=connected=true;
        }
        public void Recoil(Vector3 displacement,float duration)
        {
            Play(CombatMotion.Hit);
            push=displacement;
            body.Rig.Update(.065f);
            StopFor(duration);
        }
        public void StopFor(float seconds)
        {
            freeze=seconds;
            body.Rig.speed=0;
        }

        void Contact()
        {
            if(!opponent || opponent.State==CombatMotion.Dodge || opponent.State is CombatMotion.Air or CombatMotion.Jump) return;
            Vector3 d=opponent.transform.position-transform.position;
            if(d.magnitude>2.25f || (map.Move(transform.position,new Vector3(d.x,0,d.z))-opponent.transform.position).sqrMagnitude>.01f || Vector3.Dot(transform.forward,d.normalized)<.22f) return;
            connected=true;
            bool guard=opponent.State==CombatMotion.Block;
            if(!guard)
            {
                Hits++;
                opponent.Play(CombatMotion.Hit);
                opponent.push=d.normalized*(State==CombatMotion.Third?1.15f:.32f);
                // 在冻结前先让受击姿势进入过渡，避免完全定格在待机。
                opponent.body.Rig.Update(.065f);
            }
            sparks.transform.position=opponent.transform.position+Vector3.up*1.1f-d.normalized*.23f;
            sparks.Emit(guard?12:36);
            Impact?.Invoke(guard);
            float duration=Mathf.Clamp(guard?Track.guard:Track.stop,40,75)*.001f;
            StopFor(duration);
            opponent.StopFor(duration);
            if(view) view.Shake(guard?Track.shake*.5f:Track.shake);
            if(Slash==null) Debug.Log($"CONTACT {State} frame={Frame:F1} guard={guard} stop={duration*1000:F0}ms");
        }

        public void Tick(Vector3 dir,bool attack=false,bool dodge=false,bool jump=false,bool block=false,bool glideHold=false)
        {
            if(!Special && attack && Striking && Frame<=Track.limit && Track.limit>0) queued=true;
            if(freeze>0)
            {
                freeze-=Time.unscaledDeltaTime;
                if(freeze>0) return;
                body.Rig.speed=1;
            }
            if(jump && Qinggong.CanJump(enforceStamina) && (State is CombatMotion.Jump or CombatMotion.Air)) Play(CombatMotion.Jump);
            if(State==CombatMotion.Block && !block) { body.Rig.speed=1; Play(CombatMotion.Idle); }
            if(Free || (Striking && Frame>=Track.cancel && (block||dodge)))
            {
                if(dir.sqrMagnitude>.01f) transform.rotation=Quaternion.LookRotation(dir);
                if(dodge) Play(CombatMotion.Dodge);
                else if(block) Play(CombatMotion.Block);
                else if(jump && Qinggong.CanJump(enforceStamina)) Play(CombatMotion.Jump);
                else if(attack) Play(CombatMotion.First);
                else if(Free)
                {
                    var move=dir.sqrMagnitude>.01f?CombatMotion.Run:CombatMotion.Idle;
                    if(State!=move) Play(move);
                }
            }
            float dt=Time.deltaTime,prev=Frame,old=Phase;
            Frame+=dt*60;
            if(State==CombatMotion.Block && Frame>=Track.frames*.45f)
            {
                Frame=Track.frames*.45f;
                body.Rig.speed=0;
            }
            if(Free) Frame%=Track.frames;
            bool flying=State==CombatMotion.Jump || State==CombatMotion.Air;
            bool wantGlide=flying && glideHold;
            float airHorizSpeed=wantGlide && vertical<=0f?QinggongState.GlideForwardSpeed:6.8f;
            Vector3 moveDir=dir;
            if(wantGlide && vertical<=0f && moveDir.sqrMagnitude<.01f) moveDir=transform.forward*(QinggongState.GlideMinCruiseSpeed/airHorizSpeed);
            var delta=(Free||flying)?moveDir*((flying?airHorizSpeed:speed)*dt):Vector3.zero;
            if(flying && dir.sqrMagnitude>.01f) transform.rotation=Quaternion.LookRotation(dir);
            if(Striking || State==CombatMotion.Dodge || State==CombatMotion.Hit)
            {
                // 对前冲曲线取差分，帧率波动不会累积额外距离。
                float Ease(float t)=>Mathf.SmoothStep(0,1,t*(State==CombatMotion.Dodge?1.15f:2));
                var displacement=State==CombatMotion.Hit?push:transform.forward*(State==CombatMotion.Dodge?2.65f:.34f);
                delta=displacement*(Ease(Phase)-Ease(old));
            }
            var p=transform.position;
            map.Sample(p.x,p.z,out float groundY);
            if(map.landing!=null && (flying || p.y>groundY+.48f))
            {
                p=map.landing.Move(map,p,delta,flying,out float floor);
                if(!flying && p.y-floor>.48f)
                {
                    Play(CombatMotion.Air);
                    flying=true;
                }
                if(flying)
                {
                    Qinggong.StepVertical(dt,wantGlide,enforceStamina,ref vertical,out float dy);
                    p.y+=dy;
                    if(vertical<=0 && p.y<=floor)
                    {
                        p.y=floor;
                        Play(CombatMotion.Land);
                    }
                }
            }
            else p=map.Move(p,delta);
            Qinggong.TickRecovery(dt,flying);
            transform.position=p;
            springs.effort=Mathf.MoveTowards(springs.effort,Striking||State==CombatMotion.Hit?1:0,dt*7);
            if(Striking && !Special && prev<Track.emit && Frame>=Track.emit) Slash?.Invoke((int)State-(int)CombatMotion.First);
            trail.emitting=trim.emitting=Slash==null && Striking && Frame>=Track.emit && Frame<=Track.finish;
            if(Striking && !connected && prev<=Track.end && Frame>=Mathf.Lerp(Track.start,Track.end,.46f)) Contact();
            if(Paused) return;
            if(queued && Frame>=Track.chain) Play(State+1);
            else if(State==CombatMotion.Air && Frame>=Track.frames) Frame%=Track.frames;
            else if(!Free && Frame>=Track.frames)
                Play(State==CombatMotion.Jump?CombatMotion.Air:CombatMotion.Idle);
        }
    }
}
