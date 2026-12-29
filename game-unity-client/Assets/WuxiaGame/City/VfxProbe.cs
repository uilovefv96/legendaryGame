#if UNITY_STANDALONE_WIN
using System.Collections;
using System.IO;
using EngineCore.Rendering;
using UnityEngine;

namespace WuxiaGame.City
{
    public sealed class VfxProbe : MonoBehaviour
    {
        CoreCity c;
        Battle b;
        IEnumerator Snap(string key)
        {
            yield return new WaitForEndOfFrame();
            var frame=ScreenCapture.CaptureScreenshotAsTexture();
            File.WriteAllBytes(Path.Combine(LookSwitcher.Option("-vfxBoard"),key+".png"),frame.EncodeToPNG());
            Destroy(frame);
            Debug.Log($"VFX {key} combo={b.Combo} energy={b.Energy} hero={c.Hero.position}");
        }
        void Place(float z)
        {
            c.Hero.SetPositionAndRotation(new Vector3(-1,0,z),Quaternion.Euler(0,90,0));
            c.enemy.transform.position=new Vector3(1,0,z);
            b.Enemies[1].actor.transform.position=new Vector3(2,0,z-1.35f);
            b.Enemies[2].actor.transform.position=new Vector3(2,0,z+1.35f);
            c.patrol.Interrupt();
        }
        IEnumerator Start()
        {
            Application.runInBackground=true;
            QualitySettings.vSyncCount=0;
            Application.targetFrameRate=-1;
            c=GetComponent<CoreCity>(); b=c.Battle;
            Debug.Log($"VFX {SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height} {QualitySettings.names[QualitySettings.GetQualityLevel()]}");
            c.view.Orbit(68,29,6);
            yield return new WaitForSeconds(2);
            Place(-2);
            while(!b.Cast(1)) yield return null;
            yield return new WaitForSeconds(.16f);
            if(b.Combo!=3 || b.Cast(1)) throw new InvalidDataException("剑阵命中或冷却异常");
            yield return Snap("thunder");
            c.view.Orbit(16,18,5.4f);
            while(!c.player.Free) yield return null;
            Place(-2);
            while(!b.Cast(2)) yield return null;
            yield return new WaitForSeconds(.236f);
            if(b.Combo!=6 || b.Cast(2)) throw new InvalidDataException("突进命中或冷却异常");
            yield return Snap("wind");
            c.view.Orbit(245,13,5.7f);
            yield return new WaitForSeconds(.6f);
            yield return Snap("hud");
            c.Climate.night=true;
            c.Climate.Set(Preset.A,Weather.Rain,Shot.Wide);
            c.view.Orbit(146,16,5.8f);
            while(b.Remaining[1]>0) yield return null;
            Place(-4);
            while(!b.Cast(1)) yield return null;
            yield return new WaitForSeconds(.18f);
            yield return Snap("night");
            c.Climate.night=false;
            c.Climate.Set(Preset.A,Weather.Clear,Shot.Wide);
            b.Crowd.Posing=true;
            for(int i=0;i<b.Crowd.Count;i++) b.Crowd.Person(i).position=new Vector3(3.4f+i/6*1.22f,0,-5+i%6*1.18f);
            c.view.Orbit(90,16,4.6f);
            while(b.Remaining[1]>0) yield return null;
            Place(-2);
            while(!b.Cast(1)) yield return null;
            yield return new WaitForSeconds(.14f);
            yield return Snap("crowd");
            var fx=GetComponent<EngineCore.CombatEffects>();
            b.Measure=fx.Measure=true;
            float start=Time.realtimeSinceStartup;
            int frames=0;
            while(Time.realtimeSinceStartup-start<12)
            {
                c.view.Orbit(90+8*Mathf.Sin(Time.time),16,4.6f);
                if(c.player.Free)
                {
                    if(b.Remaining[1]<=0) { Place(-2); b.Cast(1); }
                    else if(b.Remaining[2]<=0 && b.Energy>=54) { Place(-2); b.Cast(2); }
                    else
                    {
                        var delta=c.enemy.transform.position-c.Hero.position;
                        if(delta.sqrMagnitude>.01f) c.Hero.forward=delta.normalized;
                        c.player.Play(EngineCore.CombatMotion.First);
                    }
                }
                frames++;
                yield return null;
            }
            Debug.Log($"VFX fps={frames/(Time.realtimeSinceStartup-start):F2} count={b.Crowd.Count} frames={frames}");
            Debug.Log($"ALLOC combat={b.Allocated} fx={fx.Allocated} focused={Application.isFocused}");
            Application.Quit();
        }
    }
}
#endif
