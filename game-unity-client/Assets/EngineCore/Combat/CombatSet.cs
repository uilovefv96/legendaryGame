using System;
using UnityEngine;

namespace EngineCore
{
    public enum CombatMotion { Idle, Run, Jump, Air, Land, First, Second, Third, Dodge, Block, Hit }
    [Serializable] public class MoveTrack
    {
        public string clip;
        public int frames,start,end,chain,limit,cancel,stop,guard,emit,finish,fade;
        public float shake,width;
        public int Hash => Animator.StringToHash("Base Layer."+clip);
    }
    [Serializable] public class CombatSet { public string[] actors; public MoveTrack[] moves; }
}
