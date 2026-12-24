using Legendary.Protocol;
using UnityEngine;

/// <summary>本机挥剑反馈。空挥也播放，但不修改服务端确认的位置、冷却或伤害。</summary>
internal sealed class KnightAttackAnimation : MonoBehaviour
{
    private const float FrameSeconds = 0.06f;
    private SpriteRenderer view;
    private Sprite idle;
    private Sprite[][] directions;
    private Sprite[] active;
    private float started;
    internal bool IsPlaying => active != null;

    internal void Play(Direction direction)
    {
        if (active != null || direction == Direction.Unspecified) return;
        if (directions == null)
        {
            view = GetComponent<SpriteRenderer>();
            idle = view.sprite;
            var sheet = TinySwordsSprites.Load("OutpostKnightAttack").texture;
            var feet = new Vector2(0.5f, 0.33f);
            directions = new[] {
                OutpostFrames.Read(sheet, 0, 6, feet, 72),
                OutpostFrames.Read(sheet, 2, 6, feet, 72),
                OutpostFrames.Read(sheet, 4, 6, feet, 72)
            };
        }
        active = directions[direction == Direction.Up ? 2 : direction == Direction.Down ? 1 : 0];
        if (direction == Direction.Right || direction == Direction.Left) view.flipX = direction == Direction.Left;
        else view.flipX = false;
        started = Time.unscaledTime;
        view.sprite = active[0];
    }

    private void Update()
    {
        if (active == null) return;
        int index = (int)((Time.unscaledTime - started) / FrameSeconds);
        if (index < active.Length) view.sprite = active[index];
        else ResetPose();
    }

    internal void ResetPose()
    {
        if (active == null) return;
        active = null;
        view.sprite = idle;
    }

    private void OnDestroy()
    {
        if (directions == null) return;
        foreach (Sprite[] frames in directions)
            foreach (Sprite frame in frames) Destroy(frame);
    }
}
