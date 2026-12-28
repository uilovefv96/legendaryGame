#if UNITY_STANDALONE_WIN
using System.Collections;
using System.IO;
using EngineCore;
using EngineCore.Rendering;
using UnityEngine;

namespace WuxiaGame.City
{
    public sealed class CombatProbe : MonoBehaviour
    {
        CoreCity city;
        HumanoidCombatController hero,foe;
        string folder;
        bool hold,run;
        HumanoidCombatController[] party;
        void Update()
        {
            if(!hero) return;
            hero.Tick(run?hero.transform.forward:Vector3.zero,block:hold);
            foe.Tick(Vector3.zero);
            if(party!=null) foreach(var actor in party) actor.Tick(Vector3.zero);
        }
        void Aim(Vector3 at,float size,float pitch,float yaw)
        {
            var cam=city.Lens;
            cam.orthographicSize=size;
            cam.transform.rotation=Quaternion.Euler(pitch,yaw,0);
            cam.transform.position=at-cam.transform.forward*(size>2.5f?3.7f:1.97f);
        }
        void Place(float yaw=135)
        {
            hero.transform.position=new Vector3(-.9f,0,-2);
            hero.transform.rotation=Quaternion.Euler(0,yaw,0);
            foe.transform.position=new Vector3(1.05f,0,-2);
            foe.transform.rotation=Quaternion.Euler(0,-90,0);
        }
        IEnumerator Snap(string id)
        {
            yield return new WaitForEndOfFrame();
            var frame=ScreenCapture.CaptureScreenshotAsTexture();
            File.WriteAllBytes(Path.Combine(folder,id+".png"),frame.EncodeToPNG());
            Destroy(frame);
            Debug.Log($"SHOT {id} {hero.State} frame={hero.Frame:F1} foe={foe.State} hits={hero.Hits} rig={hero.body.Rig.GetCurrentAnimatorStateInfo(0).normalizedTime:F2}");
        }
        IEnumerator Start()
        {
            folder=LookSwitcher.Option("-combatBoard");
            Application.runInBackground=true;
            QualitySettings.vSyncCount=0;
            float previousDelta=Time.maximumDeltaTime;
            Time.maximumDeltaTime=.033f;
            city=GetComponent<CoreCity>(); hero=city.player; foe=city.enemy;
            city.Hud.enabled=false; city.view.enabled=false;
            Place();
            foe.transform.position+=Vector3.right*6;
            Aim(new Vector3(-.9f,1,-2),1.2f,9,-8);
            yield return new WaitForSeconds(1);
            Debug.Log($"PROBE {SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height} {city.Stream.Active} {city.Lights}");
            yield return Snap("idle");
            run=true; yield return new WaitForSeconds(.22f);
            Aim(hero.transform.position+Vector3.up*.85f,1.15f,10,-8);
            yield return Snap("run");
            run=false; Place(); foe.transform.position+=Vector3.right*6;
            hero.Play(CombatMotion.Jump);
            yield return new WaitForSeconds(.75f);
            Aim(new Vector3(-.9f,1.75f,-2),2.03f,14,-8);
            yield return Snap("air");
            yield return new WaitForSeconds(1.4f);
            Place(90); Aim(new Vector3(.18f,1.23f,-2),1.53f,13,-5);
            hero.Tick(Vector3.zero,true);
            for(int i=0;i<3;i++)
            {
                float until=Time.time+2;
                while(hero.Hits<=i && Time.time<until) yield return null;
                if(hero.Hits<=i || foe.State!=CombatMotion.Hit || !hero.Paused) throw new InvalidDataException("未命中 "+i);
                yield return Snap("hit"+i);
                if(i<2) hero.Tick(Vector3.zero,true);
            }
            yield return new WaitForSeconds(1.1f);
            city.kitSword.Equip(hero,3); Place(130); foe.transform.position+=Vector3.right*6;
            hero.Play(CombatMotion.Dodge); yield return new WaitForSeconds(.31f);
            Aim(hero.transform.position+Vector3.up*.78f,1.05f,14,-8);
            yield return Snap("dodge");
            yield return new WaitForSeconds(.35f);
            Place(150); foe.transform.position+=Vector3.right*6; hold=true;
            Aim(hero.transform.position+Vector3.up,1.08f,9,-8);
            yield return new WaitForSeconds(.5f); yield return Snap("guard"); hold=false;
            yield return null;
            party=new[]{city.Spawn(0,Vector3.zero),city.Spawn(1,Vector3.zero),city.Spawn(2,Vector3.zero)};
            var all=new[]{party[0],party[1],party[2],hero,foe};
            hero.opponent=foe.opponent=null;
            for(int i=0;i<5;i++)
            {
                all[i].transform.position=new Vector3((i-2)*1.92f,0,-2);
                all[i].transform.rotation=Quaternion.Euler(0,146,0);
            }
            Aim(new Vector3(0,1.1f,-2),2.85f,14,0);
            yield return new WaitForSeconds(.5f);
            for(int i=0;i<4;i++)
            {
                foreach(var actor in all) actor.Play(i==0?CombatMotion.Idle:CombatMotion.First+i-1);
                yield return new WaitForSeconds(i==3?.54f:.39f);
                yield return Snap("party"+i);
            }
            foreach(var actor in party) actor.gameObject.SetActive(false);
            party=null; Place(134); foe.transform.rotation=Quaternion.Euler(0,-118,0);
            hero.transform.position=new Vector3(-4.55f,0,-12.65f);
            foe.transform.position=new Vector3(-2.1f,0,-12.65f);
            hero.Play(CombatMotion.Idle); foe.Play(CombatMotion.Idle);
            city.Climate.Set(Preset.A,Weather.Snow,Shot.Wide);
            city.Hud.enabled=true;
            Aim(new Vector3(-3.3f,1.12f,-12.65f),1.48f,16,0);
            yield return new WaitForSeconds(6);
            yield return Snap("showcase");
            Time.maximumDeltaTime=previousDelta;
            hero.opponent=foe; foe.opponent=hero;
            Place(90);
            city.view.enabled=true; city.Lens.orthographicSize=4.4f;
            city.Lens.transform.rotation=Quaternion.Euler(45,-45,0);
            yield return new WaitForSeconds(1);
            yield return Snap("gameplay");
            int count=Time.frameCount;
            double start=Time.realtimeSinceStartupAsDouble;
            for(int i=0;i<3;i++)
            {
                Place(90); hero.Play(CombatMotion.First);
                yield return new WaitForSeconds(.35f); hero.Tick(Vector3.zero,true);
                yield return new WaitForSeconds(.55f); hero.Tick(Vector3.zero,true);
                yield return new WaitForSeconds(1.75f);
            }
            Debug.Log($"BENCH fps={(Time.frameCount-count)/(Time.realtimeSinceStartupAsDouble-start):F2} hits={hero.Hits}");
            Application.Quit();
        }
    }
}
#endif
