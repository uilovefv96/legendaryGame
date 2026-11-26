using UnityEngine;

internal static class TinySwordsSprites
{
    internal static Sprite Load(string name)
    {
        // 导入的 Sprite 由 Unity 共享；角色离场只销毁视图，不能销毁其他角色还在用的贴图。
        Sprite sprite = Resources.Load<Sprite>("TinySwords/" + name);
        if (sprite == null) Debug.LogError("缺少 Tiny Swords Sprite：" + name);
        return sprite;
    }
}
