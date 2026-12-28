using UnityEngine;

namespace EngineCore
{
    public sealed class ActionPlayer : MonoBehaviour
    {
        public Animator animator;
        public Move Current { get; private set; }
        public float Phase { get; private set; } = 1;
        float pause;
        float previousSpeed;

        public void Play(Move move)
        {
            Current = move;
            Phase = 0;
            if (animator && animator.runtimeAnimatorController)
                animator.CrossFadeInFixedTime(move.state, move.fade);
        }

        // 只暂停当前角色的表现时钟，不改场景时间或推断命中。
        public void Impact(FollowCamera view)
        {
            if (!Current) return;
            view.Shake(Current.shake);
            if (animator && pause <= 0 && Current.hitStop > 0)
            {
                previousSpeed = animator.speed;
                animator.speed = 0;
            }
            pause = Mathf.Max(pause, Current.hitStop);
        }

        void Update()
        {
            if (pause > 0)
            {
                pause -= Time.unscaledDeltaTime;
                if (pause <= 0 && animator) animator.speed = previousSpeed;
                return;
            }
            if (Current) Phase = Mathf.Clamp01(Phase + Time.deltaTime / Current.duration);
        }

        void OnDisable()
        {
            if (pause > 0 && animator) animator.speed = previousSpeed;
            pause = 0;
        }
    }
}
