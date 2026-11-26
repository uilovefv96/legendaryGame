using Legendary.Protocol;
using UnityEngine;

/// <summary>
/// 远程骑士视图。蓝色盔甲用来区分本地与远程玩家。
/// </summary>
public sealed class RemotePlayerView : MonoBehaviour
{
    // 这是画面过渡时长，不是服务端 Tick 或移动冷却。
    private const float MoveDurationSeconds = 0.1f;
    private bool hasPosition;
    private Vector3 moveStart;
    private Vector3 moveTarget;
    private double moveStartedAt;

    private void Awake()
    {
        var spriteRenderer = gameObject.AddComponent<SpriteRenderer>();
        spriteRenderer.sprite = TinySwordsSprites.Load("RemoteKnight");
        spriteRenderer.sortingOrder = 9;
    }

    public void Apply(PlayerPositionSnapshot snapshot)
    {
        var position = new Vector3(snapshot.X, snapshot.Y, 0f);
        if (!hasPosition)
        {
            // 进场或重连时是新视图，直接落在快照位置，不从原点滑入。
            transform.position = moveTarget = position;
            hasPosition = true;
            return;
        }

        // 启动器每帧读取最新快照；同一目标不能重置插值计时。
        if (position == moveTarget) return;
        moveStart = transform.position;
        moveTarget = position;
        moveStartedAt = Time.unscaledTimeAsDouble;
    }

    private void Update()
    {
        if (!hasPosition || transform.position.Equals(moveTarget)) return;

        // 新目标从当前画面位置开始；不改 Store，也不推测下一格。
        float elapsed = (float)(Time.unscaledTimeAsDouble - moveStartedAt);
        transform.position = elapsed >= MoveDurationSeconds
            ? moveTarget
            : Vector3.Lerp(moveStart, moveTarget, elapsed / MoveDurationSeconds);
    }
}
