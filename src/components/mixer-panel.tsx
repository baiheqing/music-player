import { useEffect, useRef } from 'react';
import { ArrowCounterClockwise, X } from '@phosphor-icons/react';
import { Slider } from '@/components/slider';
import { EQ_BANDS, MIXER_RANGE, mixer } from '@/audio/mixer';
import { PRESETS, useMixer, type PresetId } from '@/stores/mixer';

const formatFreq = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

const formatDb = (db: number) => {
  if (Math.abs(db) < 0.05) return '0';
  return `${db > 0 ? '+' : ''}${db.toFixed(1).replace(/\.0$/, '')}`;
};

/**
 * Output level, written straight to the DOM: at 60fps a React state update
 * would re-render all ten faders on every frame.
 */
function OutputMeter() {
  const fillRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    let shown = 0;

    const tick = () => {
      const next = mixer.level();
      // Fast attack, slow release, like a real VU needle.
      shown = next > shown ? next : shown * 0.9;
      if (fillRef.current) fillRef.current.style.transform = `scaleY(${shown.toFixed(3)})`;
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="mixer-meter" aria-hidden="true">
      <span className="mixer-meter-label">OUT</span>
      <div className="mixer-meter-track">
        <div className="mixer-meter-fill" ref={fillRef} />
      </div>
    </div>
  );
}

interface MixerPanelProps {
  onClose: () => void;
}

export function MixerPanel({ onClose }: MixerPanelProps) {
  const enabled = useMixer((state) => state.enabled);
  const preamp = useMixer((state) => state.preamp);
  const balance = useMixer((state) => state.balance);
  const gains = useMixer((state) => state.gains);
  const preset = useMixer((state) => state.preset);

  const setGain = useMixer((state) => state.setGain);
  const setPreamp = useMixer((state) => state.setPreamp);
  const setBalance = useMixer((state) => state.setBalance);
  const applyPreset = useMixer((state) => state.applyPreset);
  const setEnabled = useMixer((state) => state.setEnabled);
  const reset = useMixer((state) => state.reset);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      // The toggle button lives outside the panel; let its own click close it.
      if ((event.target as Element | null)?.closest('.mixer-anchor')) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <section className="mixer-panel" role="dialog" aria-label="混音器">
      <header className="mixer-head">
        <div className="mixer-heading">
          <span className="mixer-title">MIXER</span>
          <span className="mixer-sub">10 段均衡 · 前级 · 声道</span>
        </div>

        <select
          className="mixer-select"
          value={preset}
          aria-label="均衡器预设"
          onChange={(event) => applyPreset(event.target.value as PresetId)}
        >
          {preset === 'custom' && <option value="custom">自定义</option>}
          {PRESETS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          className={`mixer-bypass${enabled ? '' : ' is-bypassed'}`}
          onClick={() => setEnabled(!enabled)}
          aria-pressed={!enabled}
          title={enabled ? '旁路处理（A/B 对比）' : '重新启用处理'}
        >
          {enabled ? '启用' : '旁路'}
        </button>

        <button type="button" className="icon-button" onClick={reset} aria-label="重置混音器" title="恢复平直">
          <ArrowCounterClockwise size={14} weight="regular" />
        </button>

        <button type="button" className="icon-button" onClick={onClose} aria-label="关闭混音器">
          <X size={14} weight="regular" />
        </button>
      </header>

      <div className="mixer-body">
        <OutputMeter />

        <div className="mixer-bands">
          {EQ_BANDS.map((band, index) => (
            <div className={`eq-band${enabled ? '' : ' is-bypassed'}`} key={band}>
              <span className="eq-db">{formatDb(gains[index] ?? 0)}</span>
              <input
                type="range"
                className="eq-fader"
                min={-MIXER_RANGE}
                max={MIXER_RANGE}
                step={0.5}
                value={gains[index] ?? 0}
                aria-label={`${formatFreq(band)} 赫兹`}
                title="双击归零"
                onChange={(event) => setGain(index, Number(event.target.value))}
                onDoubleClick={() => setGain(index, 0)}
              />
              <span className="eq-freq">{formatFreq(band)}</span>
            </div>
          ))}
        </div>
      </div>

      <footer className="mixer-foot">
        <label className="mixer-knob">
          <span className="mixer-knob-label">PREAMP</span>
          <Slider
            value={preamp}
            min={-MIXER_RANGE}
            max={MIXER_RANGE}
            step={0.5}
            onChange={setPreamp}
            ariaLabel="前级增益"
          />
          <span className="mixer-knob-value">{formatDb(preamp)} dB</span>
        </label>

        <label className="mixer-knob">
          <span className="mixer-knob-label">BALANCE</span>
          <Slider
            value={balance}
            min={-1}
            max={1}
            step={0.01}
            onChange={setBalance}
            ariaLabel="声道平衡"
          />
          <span className="mixer-knob-value">
            {Math.abs(balance) < 0.01 ? 'C' : balance < 0 ? `L${Math.round(-balance * 100)}` : `R${Math.round(balance * 100)}`}
          </span>
        </label>
      </footer>
    </section>
  );
}
