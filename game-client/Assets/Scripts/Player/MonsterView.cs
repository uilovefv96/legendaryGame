using Legendary.Protocol;
using UnityEngine;

/// <summary>怪物的暖色像素表现，血量仍完全来自服务端快照。</summary>
public sealed class MonsterView : MonoBehaviour
{
    private void Awake()
    {
        var spriteRenderer = gameObject.AddComponent<SpriteRenderer>();
        spriteRenderer.sprite = TinySwordsSprites.Load("TorchMonster");
        spriteRenderer.sortingOrder = 8;
    }

    public void Apply(MonsterSnapshot snapshot)
    {
        transform.position = new Vector3(snapshot.X, snapshot.Y, 0f);
        gameObject.name = "Monster-" + snapshot.MonsterId + "-HP-" + snapshot.Health;
    }
}
