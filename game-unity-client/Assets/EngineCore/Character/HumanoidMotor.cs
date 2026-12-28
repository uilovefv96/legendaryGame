using UnityEngine;
using UnityEngine.InputSystem;

namespace EngineCore
{
    public sealed class HumanoidMotor : MonoBehaviour
    {
        public Animator animator;
        public Vector2 ReadMovement()
        {
            var keys = Keyboard.current;
            if (keys == null) return default;
            return new Vector2(keys.dKey.ReadValue() - keys.aKey.ReadValue(),
                keys.wKey.ReadValue() - keys.sKey.ReadValue()).normalized;
        }

        public bool AttackPressed => Keyboard.current?.spaceKey.wasPressedThisFrame == true;

        // 离线预览限定在局部活动区；联机时只发送输入意图。
        public void PreviewMove(Vector2 input, float speed, Vector2 limits)
        {
            var p = transform.localPosition + new Vector3(input.x, 0, input.y) * (speed * Time.deltaTime);
            transform.localPosition = new Vector3(Mathf.Clamp(p.x, -limits.x, limits.x), p.y,
                Mathf.Clamp(p.z, -limits.y, limits.y));
        }

        public void Equip(Transform item, HumanBodyBones socket, Vector3 offset, Quaternion rotation)
        {
            item.SetParent(animator.GetBoneTransform(socket), false);
            item.SetLocalPositionAndRotation(offset, rotation);
        }

        public bool Morph(SkinnedMeshRenderer face, string key, float weight)
        {
            int i = face.sharedMesh.GetBlendShapeIndex(key);
            if (i < 0) return false;
            face.SetBlendShapeWeight(i, Mathf.Clamp01(weight) * 100);
            return true;
        }
    }
}
