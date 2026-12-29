using UnityEngine;

namespace EngineCore
{
    /// <summary>
    /// 零 GC 纯 C# 高武大轻功状态机（三段跃 + 空中滑翔缓降 + 气力消耗/延迟回复 + 落地减震）。
    /// 由 HumanoidCombatController 与 WorldM1KController 共同复用，不依赖任何业务程序集。
    /// </summary>
    public sealed class QinggongState
    {
        public const int MaxStages = 3;
        public const float MaxStamina = 100f;

        public const float Stage1Impulse = 14.0f;
        public const float Stage2Impulse = 14.2f;
        public const float Stage3Impulse = 14.5f;

        public const float Stage1Cost = 16f;
        public const float Stage2Cost = 18f;
        public const float Stage3Cost = 20f;

        public const float Gravity = 20.0f;
        public const float GlideTerminalVel = -2.35f;
        public const float GlideAccel = 38.0f;
        public const float GlideForwardSpeed = 9.6f;
        public const float GlideMinCruiseSpeed = 5.5f;
        public const float GlideStaminaPerSec = 12.0f;
        public const float GlidePitchDeg = 12.0f;

        public const float RegenDelay = 0.75f;
        public const float GroundRegenPerSec = 28.0f;
        public const float LandingDampDuration = 0.22f;

        public float Stamina { get; private set; } = MaxStamina;
        public float StaminaNormalized => Mathf.Clamp01(Stamina / MaxStamina);
        public int Steps { get; private set; }
        public bool Gliding { get; private set; }
        public float RegenDelayTimer { get; private set; }
        public float LandingDampTimer { get; private set; }
        public float LandingDampFactor => LandingDampTimer > 0f
            ? Mathf.Sin(Mathf.Clamp01(LandingDampTimer / LandingDampDuration) * Mathf.PI)
            : 0f;

        public float NextStageCost() => Steps switch
        {
            0 => Stage1Cost,
            1 => Stage2Cost,
            2 => Stage3Cost,
            _ => MaxStamina
        };

        public bool CanJump(bool enforceStamina)
        {
            if (Steps >= MaxStages) return false;
            return !enforceStamina || Stamina >= NextStageCost();
        }

        public bool TryLaunch(bool enforceStamina, out float launchVel)
        {
            if (!CanJump(enforceStamina))
            {
                launchVel = 0f;
                return false;
            }

            float cost = NextStageCost();
            Steps++;
            if (enforceStamina)
            {
                Stamina = Mathf.Max(0f, Stamina - cost);
                RegenDelayTimer = RegenDelay;
            }
            Gliding = false;
            launchVel = Steps switch
            {
                1 => Stage1Impulse,
                2 => Stage2Impulse,
                _ => Stage3Impulse
            };
            return true;
        }

        public void StepVertical(float dt, bool glideHeld, bool enforceStamina, ref float verticalVel, out float deltaY)
        {
            bool canGlide = glideHeld && verticalVel <= 0f && (!enforceStamina || Stamina > 0.25f);
            if (canGlide)
            {
                Gliding = true;
                if (enforceStamina)
                {
                    Stamina = Mathf.Max(0f, Stamina - GlideStaminaPerSec * dt);
                    RegenDelayTimer = RegenDelay;
                }
                verticalVel = Mathf.MoveTowards(verticalVel, GlideTerminalVel, GlideAccel * dt);
                deltaY = verticalVel * dt;
                return;
            }

            Gliding = false;
            deltaY = (verticalVel - 0.5f * Gravity * dt) * dt;
            verticalVel -= Gravity * dt;
        }

        public void OnLanded()
        {
            Steps = 0;
            Gliding = false;
            LandingDampTimer = LandingDampDuration;
        }

        public void TickRecovery(float dt, bool airborne)
        {
            if (LandingDampTimer > 0f)
                LandingDampTimer = Mathf.Max(0f, LandingDampTimer - dt);

            if (airborne || Gliding) return;

            if (RegenDelayTimer > 0f)
            {
                RegenDelayTimer = Mathf.Max(0f, RegenDelayTimer - dt);
                return;
            }

            if (Stamina < MaxStamina)
                Stamina = Mathf.Min(MaxStamina, Stamina + GroundRegenPerSec * dt);
        }

        public void SetStaminaForProbe(float value)
        {
            Stamina = Mathf.Clamp(value, 0f, MaxStamina);
            RegenDelayTimer = 0f;
        }

        public void ResetFull()
        {
            Stamina = MaxStamina;
            Steps = 0;
            Gliding = false;
            RegenDelayTimer = 0f;
            LandingDampTimer = 0f;
        }
    }
}
