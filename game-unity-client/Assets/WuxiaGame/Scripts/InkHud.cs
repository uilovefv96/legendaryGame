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

        void OnGUI()
        {
            if (title == null)
            {
                title = new GUIStyle(GUI.skin.label) { fontSize = 25, alignment = TextAnchor.MiddleCenter };
                title.normal.textColor = new Color(1, .89f, .65f);
                caption = new GUIStyle(title) { fontSize = 15 };
                caption.normal.textColor = new Color(.76f, .94f, .92f);
                title.font = caption.font = Resources.Load<Font>("LinchuanHUD");
            }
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
