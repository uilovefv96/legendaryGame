using Legendary.Protocol;
using UnityEngine;

/// <summary>
/// 本地玩家的最小表现对象。
/// 当前用运行时创建的暖黄色方块占位，坐标直接来自服务端快照；后续再替换为正式像素精灵。
/// </summary>
public sealed class LocalPlayerView : MonoBehaviour
{
    private SpriteRenderer spriteRenderer;
    private Texture2D placeholderTexture;

    private void Awake()
    {
        spriteRenderer = gameObject.AddComponent<SpriteRenderer>();
        placeholderTexture = new Texture2D(1, 1);
        placeholderTexture.SetPixel(0, 0, new Color(1f, 0.72f, 0.25f));
        placeholderTexture.Apply();
        spriteRenderer.sprite = Sprite.Create(
            placeholderTexture,
            new Rect(0, 0, 1, 1),
            new Vector2(0.5f, 0.5f),
            1f);
        spriteRenderer.sortingOrder = 10;
    }

    /// <summary>
    /// 应用服务端确认的位置。这里不做客户端预测或插值。
    /// </summary>
    public void Apply(PlayerPositionSnapshot snapshot)
    {
        transform.position = new Vector3(snapshot.X, snapshot.Y, 0f);
    }

    private void OnDestroy()
    {
        if (spriteRenderer != null && spriteRenderer.sprite != null)
        {
            DestroyImmediate(spriteRenderer.sprite);
        }
        if (placeholderTexture != null)
        {
            DestroyImmediate(placeholderTexture);
        }
    }
}
