import { useState } from 'react'

/**
 * A damped spring on one number, stepped once per frame from `useFrame`. Drive a style with
 * `ref.current.setStyle(lerpStyle(rest, active, spring.value))`: no React re-render, and an
 * underdamped spring overshoots, which `lerpStyle` (unclamped) follows.
 */
export class Spring {
  value: number
  velocity = 0
  target: number

  constructor(
    initial = 0,
    /** Stiffness in 1/s²: higher is faster. */
    public stiffness = 400,
    /** 1 is critically damped; below 1 overshoots. */
    public dampingRatio = 0.7,
  ) {
    this.value = initial
    this.target = initial
  }

  /** Advances by `dt` seconds; returns false once settled (nothing to apply). */
  step(dt: number): boolean {
    if (this.value === this.target && this.velocity === 0) return false
    const k = this.stiffness
    const c = 2 * this.dampingRatio * Math.sqrt(k)
    const steps = Math.max(1, Math.ceil(Math.min(dt, 0.1) / (1 / 240)))
    const h = Math.min(dt, 0.1) / steps
    for (let i = 0; i < steps; i++) {
      const a = k * (this.target - this.value) - c * this.velocity
      this.velocity += a * h
      this.value += this.velocity * h
    }
    if (Math.abs(this.target - this.value) < 1e-4 && Math.abs(this.velocity) < 1e-3) {
      this.value = this.target
      this.velocity = 0
    }
    return true
  }
}

/** One {@link Spring} for the component's lifetime. */
export function useSpring(initial = 0, stiffness?: number, dampingRatio?: number): Spring {
  return useState(() => new Spring(initial, stiffness, dampingRatio))[0]
}
