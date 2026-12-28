using UnityEngine;

namespace EngineCore
{
    [RequireComponent(typeof(Camera))]
    public sealed class FollowCamera : MonoBehaviour
    {
        public Transform target;
        public float aimHeight;
        public float distance = 20;
        Vector3 focus;
        float shake;

        public void Shake(float amplitude) => shake = Mathf.Max(shake, amplitude);

        void LateUpdate()
        {
            if (!target) return;
            focus = Vector3.Lerp(focus, target.position, 1 - Mathf.Exp(-12 * Time.deltaTime));
            shake = Mathf.MoveTowards(shake, 0, Time.unscaledDeltaTime * .45f);
            transform.position = focus + Vector3.up * aimHeight - transform.forward * distance
                + transform.rotation * (Vector3)(Random.insideUnitCircle * shake);
        }
    }
}
