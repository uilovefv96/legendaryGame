using Legendary.Protocol;
using UnityEngine;

/// <summary>
/// 远程骑士视图。蓝色盔甲用来区分本地与远程玩家。
/// </summary>
public sealed class RemotePlayerView : MonoBehaviour
{
    private void Awake()
    {
        var spriteRenderer = gameObject.AddComponent<SpriteRenderer>();
        spriteRenderer.sprite = TinySwordsSprites.Load("RemoteKnight");
        spriteRenderer.sortingOrder = 9;
    }

    public void Apply(PlayerPositionSnapshot snapshot)
    {
        transform.position = new Vector3(snapshot.X, snapshot.Y, 0f);
    }
}
