using Legendary.Protocol;
using UnityEngine;

/// <summary>
/// 本地骑士视图。
/// 脚底对齐服务端坐标，换贴图不改变位置或判定。
/// </summary>
public sealed class LocalPlayerView : MonoBehaviour
{
    private KnightAttackAnimation attack;

    private void Awake()
    {
        var spriteRenderer = gameObject.AddComponent<SpriteRenderer>();
        spriteRenderer.sprite = TinySwordsSprites.Load("LocalKnight");
        spriteRenderer.sortingOrder = 10;
        attack = gameObject.AddComponent<KnightAttackAnimation>();
    }

    public void PlayAttack(Direction direction) => attack.Play(direction);

    /// <summary>
    /// 应用服务端确认的位置。这里不做客户端预测或插值。
    /// </summary>
    public void Apply(PlayerPositionSnapshot snapshot)
    {
        transform.position = new Vector3(snapshot.X, snapshot.Y, 0f);
    }
}
