using Legendary.Protocol;
using UnityEngine;

/// <summary>
/// 远程玩家的最小占位表现。颜色与本地玩家不同，方便验证多人状态同步。
/// </summary>
public sealed class RemotePlayerView : MonoBehaviour
{
    private SpriteRenderer spriteRenderer;
    private Texture2D placeholderTexture;

    private void Awake()
    {
        spriteRenderer = gameObject.AddComponent<SpriteRenderer>();
        placeholderTexture = new Texture2D(1, 1);
        placeholderTexture.SetPixel(0, 0, new Color(0.25f, 0.75f, 1f));
        placeholderTexture.Apply();
        spriteRenderer.sprite = Sprite.Create(placeholderTexture, new Rect(0, 0, 1, 1),
            new Vector2(0.5f, 0.5f), 9f);
        spriteRenderer.sortingOrder = 9;
    }

    public void Apply(PlayerPositionSnapshot snapshot)
    {
        transform.position = new Vector3(snapshot.X, snapshot.Y, 0f);
    }

    private void OnDestroy()
    {
        if (spriteRenderer != null && spriteRenderer.sprite != null) DestroyImmediate(spriteRenderer.sprite);
        if (placeholderTexture != null) DestroyImmediate(placeholderTexture);
    }
}
