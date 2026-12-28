using UnityEngine;

namespace EngineCore
{
    [CreateAssetMenu(menuName = "Combat/Move")]
    public sealed class Move : ScriptableObject
    {
        public string state;
        [Min(.01f)] public float duration = .8f;
        public float fade = .08f, hitStop = .045f, shake = .035f, radius = 1;
    }
}
