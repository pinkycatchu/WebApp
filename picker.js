// 暴露条件 → 材種 → 試験体 の順に絞って選ぶ部品（form.html 用。見た目は crack.html の選び方にそろえる）
// 使い方: const picker = window.createSpecimenPicker({ container, isSelected, onPick }); picker.setItems(specimens);
window.createSpecimenPicker = function({ container, isSelected, onPick }) {
  const CONDITION_LABELS = { NE: "暴露なし", CS: "恒温恒湿", CC: "乾湿繰り返し", OD: "屋外暴露", UV: "促進耐候性" };
  let items = [];
  let condition = "";
  let material = "";
  let message = "読み込み中...";

  const conditionOf = id => String(id).split('-')[0];
  const materialOf = id => String(id).split('-')[1] || "";

  function addHeading(text) {
    const heading = document.createElement('p');
    heading.className = "text-xs font-bold text-stone-700 mb-1";
    heading.textContent = text;
    container.appendChild(heading);
  }

  function addChips(values, current, labelOf, onClick) {
    const box = document.createElement('div');
    box.className = "flex flex-wrap gap-2 mb-3";
    values.forEach(value => {
      const button = document.createElement('button');
      button.type = "button";
      button.className = "rounded-full border px-4 py-2 text-sm font-semibold transition " +
        (value === current ? "bg-[#3ba6f1] border-[#3398e1] text-white" : "bg-white border-stone-300 text-stone-700 hover:bg-stone-50");
      button.textContent = labelOf(value);
      button.addEventListener('click', () => onClick(value));
      box.appendChild(button);
    });
    container.appendChild(box);
  }

  function render() {
    container.innerHTML = "";
    if (!items.length) {
      const text = document.createElement('p');
      text.className = "text-sm text-stone-500";
      text.textContent = message;
      container.appendChild(text);
      return;
    }
    // 一覧にない新しい記号の試験体も選べるよう、決まった順の後ろに足す
    const codes = [...new Set(items.map(item => conditionOf(item.specimen_id)))];
    const ordered = [...Object.keys(CONDITION_LABELS).filter(code => codes.includes(code)),
                     ...codes.filter(code => !CONDITION_LABELS[code])];
    addHeading("暴露条件");
    addChips(ordered, condition, code => CONDITION_LABELS[code] || code, code => { condition = code; material = ""; render(); });
    if (!condition) return;

    const inCondition = items.filter(item => conditionOf(item.specimen_id) === condition);
    const materials = [...new Set(inCondition.map(item => materialOf(item.specimen_id)))].sort();
    if (materials.length === 1) material = materials[0];
    addHeading("材種");
    addChips(materials, material, value => value, value => { material = value; render(); });
    if (!material) return;

    const grid = document.createElement('div');
    grid.className = "grid grid-cols-1 sm:grid-cols-2 gap-2";
    inCondition.filter(item => materialOf(item.specimen_id) === material).forEach(item => {
      const button = document.createElement('button');
      const selected = isSelected(item.specimen_id);
      button.type = "button";
      button.setAttribute('aria-pressed', String(selected));
      button.className = "text-left rounded-[10px] border px-4 py-3 transition " +
        (selected ? "bg-[#c1e1f7] border-[#3398e1]" : "bg-white border-stone-300 hover:bg-stone-50");
      const title = document.createElement('span');
      title.className = "block text-lg font-bold text-stone-900";
      title.textContent = (selected ? "✓ " : "") + item.specimen_id;
      const detail = document.createElement('span');
      detail.className = "block text-xs text-stone-500";
      detail.textContent = [item.status, item.current_location].filter(Boolean).join("・");
      button.append(title, detail);
      button.addEventListener('click', () => onPick(item.specimen_id));
      grid.appendChild(button);
    });
    container.appendChild(grid);
  }

  return {
    render,
    setItems(newItems) { items = newItems; render(); },
    setMessage(text) { message = text; render(); },
  };
};
