using Legendary.Protocol;
using UnityEngine;

/// <summary>怪物的最小占位表现，红色方块仅用于验证状态同步。</summary>
public sealed class MonsterView : MonoBehaviour
{
    private SpriteRenderer spriteRenderer;
    private Texture2D texture;

    private void Awake()
    {
        spriteRenderer = gameObject.AddComponent<SpriteRenderer>();
        texture = new Texture2D(1, 1);
        texture.SetPixel(0, 0, new Color(0.9f, 0.25f, 0.25f));
        texture.Apply();
        spriteRenderer.sprite = Sprite.Create(texture, new Rect(0, 0, 1, 1), new Vector2(0.5f, 0.5f), 1f);
        spriteRenderer.sortingOrder = 8;
    }

    public void Apply(MonsterSnapshot snapshot)
    {
        transform.position = new Vector3(snapshot.X, snapshot.Y, 0f);
        gameObject.name = "Monster-" + snapshot.MonsterId + "-HP-" + snapshot.Health;
    }

    private void OnDestroy()
    {
        if (spriteRenderer != null && spriteRenderer.sprite != null) DestroyImmediate(spriteRenderer.sprite);
        if (texture != null) DestroyImmediate(texture);
    }
}
