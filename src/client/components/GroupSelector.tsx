import { useId, useState } from "react";

import { MAX_GROUP_NUMBER } from "../../shared/quiz";

interface GroupSelectorProps {
  value: number;
  onChange: (group: number) => void;
  label?: string;
  disabled?: boolean;
}

export function GroupSelector({ value, onChange, label = "あなたの班", disabled = false }: GroupSelectorProps) {
  const id = useId();
  const [customInput, setCustomInput] = useState(() => value > 10 ? String(value) : "");
  const invalidCustom = customInput !== "" && (!Number.isInteger(Number(customInput)) || Number(customInput) < 11 || Number(customInput) > MAX_GROUP_NUMBER);
  const choosePreset = (group: number) => {
    setCustomInput("");
    onChange(group);
  };
  const typeCustom = (text: string) => {
    setCustomInput(text);
    const number = Number(text);
    onChange(text !== "" && Number.isInteger(number) && number >= 11 && number <= MAX_GROUP_NUMBER ? number : 0);
  };
  return <fieldset className="quiz-group-selector" disabled={disabled}>
    <legend>{label}</legend>
    <div className="quiz-group-presets">{Array.from({ length: 10 }, (_, index) => index + 1).map((group) => (
      <label key={group}><input type="radio" name={`group-${id}`} value={group} checked={value === group && customInput === ""} onChange={() => choosePreset(group)} /><span>{group}班</span></label>
    ))}</div>
    <label className="quiz-group-custom" htmlFor={`${id}-custom`}>11班以上：班番号を入力
      <input id={`${id}-custom`} type="number" inputMode="numeric" min={11} max={MAX_GROUP_NUMBER} step={1} value={customInput} placeholder="例：12" onChange={(event) => typeCustom(event.target.value)} aria-describedby={invalidCustom ? `${id}-error` : undefined} aria-invalid={invalidCustom || undefined} />
    </label>
    {invalidCustom ? <p className="quiz-group-error" id={`${id}-error`}>11以上の整数で入力してください。</p> : null}
  </fieldset>;
}
