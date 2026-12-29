using UnityEngine;
using EngineCore;

namespace WuxiaGame
{
    public sealed class InkHud : MonoBehaviour, IHud
    {
        string area, action;
        public bool combat;
        float progress;
        GUIStyle title, caption;

        public void Present(string location, string move, float phase)
        {
            area = location;
            action = move;
            progress = phase;
        }

        static void Fill(Rect rect, Color color)
        {
            GUI.color = color;
            GUI.DrawTexture(rect, Texture2D.whiteTexture);
            GUI.color = Color.white;
        }

        static readonly Color Gold=new(1,.84f,.53f),Moon=new(.89f,.98f,1),Ink=new(.018f,.056f,.074f,.84f);
        static readonly string[] Keys={"左键","Q","E","Shift","J","F"},Names={"青锋三式","惊雷剑阵","御风裂空","闪避","踏云轻功","格挡"};
        readonly string[] digits=new string[101];
        City.CoreCity city;
        HudAtlas atlas;
        GUIStyle label;
        readonly Vector2[] occupied=new Vector2[16];
        public void Bind(City.CoreCity c)
        {
            city=c;
            for(int i=0;i<digits.Length;i++) digits[i]=i.ToString();
            var points=new Vector3[c.Map.areas.Length];
            for(int i=0;i<points.Length;i++) points[i]=c.Map.areas[i].Center;
            atlas=new HudAtlas(c.Map,points);
        }
        void OnDestroy()=>atlas?.Dispose();
        void Text(float x,float y,string text,int size,Color color)
        {
            label.fontSize=size;
            var box=new Rect(x-132,y-48,264,96);
            label.normal.textColor=new Color(0,0,0,color.a*.86f);
            box.y+=2; GUI.Label(box,text,label); box.y-=2;
            label.normal.textColor=color;
            GUI.Label(box,text,label);
        }
        static void Image(Texture2D t,float x,float y,float size,Color color)
        {
            GUI.color=color;
            GUI.DrawTexture(new Rect(x-size/2,y-size/2,size,size),t);
            GUI.color=Color.white;
        }
        void DrawBattle()
        {
            var b=city.Battle;
            var matrix=GUI.matrix;
            float scale=Mathf.Min(Mathf.Min(Screen.width/1280f,Screen.height/720f),1.15f);
            float w=Screen.width/scale,h=Screen.height/scale;
            GUI.matrix=Matrix4x4.Scale(new Vector3(scale,scale,1));
            foreach(var e in b.Enemies)
            {
                var p=city.Lens.WorldToScreenPoint(e.Position+Vector3.up*2.09f);
                if(p.z<0 || p.z>16) continue;
                float x=p.x/scale,y=h-p.y/scale;
                Fill(new Rect(x-39,y,78,6),Ink);
                Fill(new Rect(x-38,y+1,76*e.hp/e.maximum,4),new Color(.96f,.34f,.19f));
            }
            int count=0;
            for(int i=0;i<b.Numbers.Length;i++)
            {
                var n=b.Numbers[i];
                float u=(Time.time-n.time)/.91f;
                if(n.text==null || u>=1) continue;
                var p=city.Lens.WorldToScreenPoint(n.point);
                if(p.z<=0) continue;
                float x=p.x/scale+(i%2==0?1:-1)*(39+u*55),y=h-p.y/scale-16-213*u+155*u*u;
                for(int j=0;j<count;j++)
                {
                    if(Mathf.Abs(occupied[j].x-x)>86 || Mathf.Abs(occupied[j].y-y)>64) continue;
                    y=occupied[j].y-65;
                    j=-1;
                }
                occupied[count++]=new Vector2(x,y);
                var c=n.critical?Gold:Moon; c.a=Mathf.Clamp01((1-u)*4);
                int size=n.critical?43+6*Mathf.RoundToInt(3*Mathf.Sin(Mathf.Min(u*4,1)*Mathf.PI)):30;
                if(n.critical) Text(x+2,y+3,n.text,size,new Color(.82f,.12f,.04f,c.a));
                Text(x,y,n.text,size,c);
            }
            float stamina=city.player?city.player.Stamina:100f;
            bool gliding=city.player && city.player.Gliding;
            Fill(new Rect(24,24,270,109),Ink);
            Fill(new Rect(24,24,2,109),Gold);
            Text(158,42,area,19,Gold);
            Text(57,70,"气血",14,Moon); Text(57,92,"真气",14,Moon); Text(57,114,"气力",14,Moon);
            Fill(new Rect(82,66,193,8),Color.black); Fill(new Rect(82,89,193,6),Color.black); Fill(new Rect(82,111,193,6),Color.black);
            Fill(new Rect(82,66,b.Health*1.93f,8),new Color(.91f,.21f,.15f));
            Fill(new Rect(82,89,b.Energy*1.93f,6),new Color(.27f,.79f,.97f));
            Fill(new Rect(82,111,stamina*1.93f,6),gliding?Gold:new Color(.42f,.88f,.68f));
            Fill(new Rect(82,66,b.Health*1.93f,1),Gold);
            if(b.Combo>0)
            {
                var c=Gold; c.a=Mathf.Clamp01(b.ComboTime*1.6f);
                Text(94,164,"青锋连诀 ·",21,c);
                Text(183,160,digits[Mathf.Min(100,b.Combo)],38+(int)(16*Mathf.Max(0,b.ComboTime-3.74f)*4),c);
                Text(242,164,"连击",22,c);
            }
            var center=new Vector2(w-108,109);
            Image(atlas.Map,center.x,center.y,174,Color.white);
            Text(center.x,213,city.Switching?"远端加载中":"F8清溪 · F9大世界",14,Gold);
            Text(center.x,17,"北",14,Gold);
            Vector2 Point(Vector3 v)=>center+atlas.Project(v)*87;
            if(b.Crowd) for(int i=0;i<b.Crowd.Count;i++)
            {
                var p=Point(b.Crowd.Person(i).position);
                Image(atlas.Dot,p.x,p.y,5,new Color(.54f,1,.91f));
            }
            var hero=Point(city.Hero.position);
            foreach(var e in b.Enemies)
            {
                var offset=Point(e.Position)-hero;
                // 近身目标保持方位，移出箭头遮挡范围。
                if(offset.sqrMagnitude<225) offset=offset.normalized*15;
                var p=hero+offset;
                Image(atlas.Dot,p.x,p.y,7,new Color(1,.18f,.09f));
            }
            var scaled=GUI.matrix;
            GUI.matrix=scaled*Matrix4x4.TRS(hero,Quaternion.Euler(0,0,city.Hero.eulerAngles.y),Vector3.one);
            Image(atlas.Arrow,0,0,27,Ink);
            Image(atlas.Arrow,0,0,22,Gold);
            GUI.matrix=scaled;
            for(int i=0;i<6;i++)
            {
                float x=w/2+(i-2.5f)*80,y=h-68;
                bool low=b.Energy<b.Cost[i];
                Fill(new Rect(x-38,y-31,76,85),Ink);
                Fill(new Rect(x-28,y-28,56,56),Gold);
                Image(atlas.Icons[i],x,y,54,low?Color.gray:Color.white);
                if(b.Remaining[i]>0)
                {
                    Image(atlas.Masks[Mathf.CeilToInt(32*b.Remaining[i]/b.Duration[i])],x,y,54,Ink);
                    Text(x,y,digits[Mathf.CeilToInt(b.Remaining[i])],23,Moon);
                }
                else if(low) { Fill(new Rect(x-27,y-27,54,54),Ink); Text(x,y,"不足",14,Color.gray); }
                Fill(new Rect(x-20,y-43,40,19),Ink);
                Text(x,y-34,Keys[i],14,Gold);
                Fill(new Rect(x-37,y+29,74,23),Ink);
            }
            // 遮罩与真气状态只影响图标。按实际像素绘制末层文字，避免分数缩放模糊笔画。
            GUI.matrix=matrix;
            int fontSize=Mathf.RoundToInt(17*scale);
            float nameY=Screen.height-Mathf.Round(28*scale);
            for(int i=0;i<Names.Length;i++)
            {
                float nameX=Mathf.Round(Screen.width*.5f+(i-2.5f)*80*scale);
                Text(nameX,nameY,Names[i],fontSize,Color.white);
            }
        }

        void OnGUI()
        {
            if(Event.current.type!=EventType.Repaint) return;
            if (title == null)
            {
                title = new GUIStyle(GUI.skin.label) { fontSize = 25, alignment = TextAnchor.MiddleCenter };
                title.normal.textColor = new Color(1, .89f, .65f);
                caption = new GUIStyle(title) { fontSize = 15 };
                caption.normal.textColor = new Color(.76f, .94f, .92f);
                title.font = caption.font = Resources.Load<Font>("LinchuanHUD");
            }
            if(atlas!=null) { label??=new GUIStyle(title); DrawBattle(); return; }
            var ink = new Color(.025f, .09f, .12f, .8f);
            Fill(new Rect(32, 32, 264, 74), ink);
            Fill(new Rect(32, 32, 3, 74), title.normal.textColor);
            GUI.Label(new Rect(32, 39, 264, 34), area, title);
            GUI.Label(new Rect(32, 71, 264, 24), "L I N C H U A N    /    江 湖", caption);
            float x = Screen.width / 2f - 176, y = Screen.height - 110;
            if(combat)
            {
                Fill(new Rect(Screen.width-356,32,324,103),ink);
                GUI.Label(new Rect(Screen.width-356,40,324,26),"F1-F4 换装    1-3 风格    R/T/Y 晴雨雪",caption);
                GUI.Label(new Rect(Screen.width-356,69,324,26),"Shift 闪避    J 轻功    F 格挡    N 昼夜",caption);
                GUI.Label(new Rect(Screen.width-356,96,324,26),"V 切视角 · 右键转镜 · 滚轮缩放",caption);
            }
            Fill(new Rect(x, y, 352, 77), ink);
            GUI.Label(new Rect(x, y + 5, 352, 35), action, title);
            GUI.Label(new Rect(x, y + 40, 352, 28), "W A S D   移步      /      SPACE   出剑", caption);
            Fill(new Rect(x, y + 75, 352 * progress, 2), title.normal.textColor);
        }
    }
}
