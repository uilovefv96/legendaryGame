using EngineCore;
using EngineCore.World;
using UnityEngine;

namespace WuxiaGame.City
{
    public sealed class ShadowPatrol : MonoBehaviour
    {
        CoreCity city;
        StreetPath nav;
        Transform sword;
        CharacterTintAndVariant equipment;
        float decision=2.5f;
        int tactic;
        bool alert=true,returning;
        public void Init(CoreCity owner)
        {
            city=owner;
            nav=new StreetPath(city.Map);
            equipment=city.enemy.gameObject.AddComponent<CharacterTintAndVariant>();
            sword=city.enemy.body.Grip.Find("青锋");
        }
        public void Tick()
        {
            var enemy=city.enemy;
            var p=enemy.transform.position;
            var d=city.Hero.position-p;
            float rise=Mathf.Abs(d.y);
            d.y=0;
            bool seen=d.magnitude<(alert?16:9) && rise<2;
            if(seen!=alert)
            {
                alert=seen;
                if(seen) equipment.Attach(sword,"Socket_Weapon_R",Vector3.up*.008f,Quaternion.Euler(0,0,180));
                else equipment.Attach(sword,"Socket_Back_Weapon",new Vector3(0,0,-.09f),Quaternion.Euler(0,0,37));
                enemy.trail.Clear(); enemy.trim.Clear();
                decision=1.45f;
                Debug.Log($"PATROL chase={seen} at={p}");
            }
            decision-=Time.deltaTime;
            bool attack=false,guard=false;
            var move=Vector3.zero;
            if(enemy.Free || enemy.State==CombatMotion.Block)
            {
                if(!alert)
                {
                    var goal=returning?new Vector3(1,0,-2):new Vector3(4,0,-15);
                    if((goal-p).sqrMagnitude<.1f) returning=!returning;
                    move=nav.Steer(p,goal,1.7f)/enemy.speed;
                }
                else if(d.magnitude>1.85f || !nav.Clear(p,city.Hero.position))
                    move=nav.Steer(p,city.Hero.position,2.75f)/enemy.speed;
                else
                {
                    if(d.sqrMagnitude>.001f) enemy.transform.rotation=Quaternion.LookRotation(d);
                    if(decision<=0) { tactic++; decision=2.8f; attack=tactic%3!=0; }
                    guard=tactic>0 && tactic%3==0 && decision>1.8f;
                }
            }
            enemy.Tick(move,attack,block:guard);
        }
        public void Interrupt()=>decision=1.15f;
    }
}
