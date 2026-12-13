"use client";
import { useEffect, useRef, useState } from "react";
import {
  MAX_PRODUCTS,
  normalizeIngredient,
  type IngredientRef,
  type IngredientSelection,
} from "../lib/recipes.ts";

type Group = "include" | "exclude";

type PickerProps = {
  ingredients: IngredientRef[];
  selection: IngredientSelection;
  onChange: (selection: IngredientSelection) => void;
};

export function IngredientPicker({
  ingredients,
  selection,
  onChange,
}: PickerProps) {
  const [open, setOpen] = useState<Group | null>(null);
  const byId = new Map(ingredients.map((i) => [i.id, i.name]));

  function toggle(group: Group, id: string, checked: boolean) {
    onChange({
      ...selection,
      [group]: checked
        ? [...selection[group], id]
        : selection[group].filter((x) => x !== id),
      required: checked
        ? selection.required
        : selection.required.filter((x) => x !== id),
    });
  }

  return (
    <>
      <div className="ingredient-groups">
        {(["include", "exclude"] as const).map((group) => (
          <section className={"ingredient-group " + group} key={group}>
            <div className="group-heading">
              <h3>{group === "include" ? "Есть в наличии" : "Исключить"}</h3>
              <span>{selection[group].length}</span>
            </div>
            {selection[group].length ? (
              <ul className="ingredient-chips">
                {selection[group].map((id) => (
                  <li key={id}>
                    <div>
                      <span>
                        {byId.get(id) ?? "Продукт отсутствует в словаре"}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggle(group, id, false)}
                        aria-label={
                          "Убрать " +
                          (byId.get(id) ?? "продукт") +
                          " из " +
                          (group === "include" ? "имеющихся" : "исключений")
                        }
                      >
                        ×
                      </button>
                    </div>
                    {group === "include" && (
                      <label className="required-check">
                        <input
                          type="checkbox"
                          checked={selection.required.includes(id)}
                          onChange={(e) =>
                            onChange({
                              ...selection,
                              required: e.target.checked
                                ? [...selection.required, id]
                                : selection.required.filter((x) => x !== id),
                            })
                          }
                        />
                        Обязательно в рецепте
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-group">
                {group === "include"
                  ? "Добавьте продукты, которые уже есть дома."
                  : "Добавьте продукты, которых не должно быть в блюде."}
              </p>
            )}
            <button
              type="button"
              className="add-ingredient"
              onClick={() => setOpen(group)}
            >
              + Выбрать из списка
            </button>
          </section>
        ))}
      </div>
      {open && (
        <IngredientDialog
          group={open}
          ingredients={ingredients}
          selection={selection}
          onToggle={(id, checked) => toggle(open, id, checked)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function IngredientDialog({
  group,
  ingredients,
  selection,
  onToggle,
  onClose,
}: {
  group: Group;
  ingredients: IngredientRef[];
  selection: IngredientSelection;
  onToggle: (id: string, checked: boolean) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const other = group === "include" ? "exclude" : "include";
  const count = selection.include.length + selection.exclude.length;
  const query = normalizeIngredient(filter);
  const visible = ingredients.filter((ingredient) =>
    normalizeIngredient(ingredient.name).includes(query),
  );
  return (
    <dialog
      ref={dialog}
      className="ingredient-dialog"
      onClose={onClose}
      aria-labelledby="picker-heading"
    >
      <div className="dialog-top">
        <h2 id="picker-heading">
          {group === "include" ? "Что есть в наличии?" : "Что исключить?"}
        </h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Закрыть список"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
      </div>
      <p className="muted">
        Отметьте продукты. Выбрано {count} из {MAX_PRODUCTS}.
      </p>
      <label className="ingredient-filter">
        Найти в списке
        <input
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Название продукта"
        />
      </label>
      <div className="ingredient-options">
        {visible.length === 0 && (
          <p role="status">Ничего не найдено. Попробуйте другое название.</p>
        )}
        {visible.map((i) => {
          const checked = selection[group].includes(i.id),
            opposite = selection[other].includes(i.id);
          return (
            <label
              key={i.id}
              className={
                checked ? "ingredient-option selected" : "ingredient-option"
              }
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={opposite || (!checked && count >= MAX_PRODUCTS)}
                onChange={(e) => onToggle(i.id, e.target.checked)}
              />
              <span>
                {i.name}
                {opposite && <small>Уже в другом списке</small>}
              </span>
            </label>
          );
        })}
      </div>
      <div className="dialog-bottom">
        <button
          type="button"
          className="button primary"
          onClick={() => dialog.current?.close()}
        >
          Готово
        </button>
      </div>
    </dialog>
  );
}
