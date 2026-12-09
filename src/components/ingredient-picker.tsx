"use client";
import { useEffect, useRef, useState } from "react";
import { MAX_PRODUCTS, type IngredientRef } from "../domain/application.ts";
import { normalizeIngredient } from "../domain/normalize.ts";
export interface Selection {
  include: string[];
  exclude: string[];
  required: string[];
}
export function IngredientPicker({
  open,
  onClose,
  ingredients,
  selection,
  onChange,
}: {
  open: "include" | "exclude" | null;
  onClose: () => void;
  ingredients: IngredientRef[];
  selection: Selection;
  onChange: (value: Selection) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    else if (!open && dialog.current?.open) dialog.current.close();
  }, [open]);
  function toggle(id: string, checked: boolean) {
    if (!open) return;
    const next = {
      ...selection,
      [open]: checked
        ? [...selection[open], id]
        : selection[open].filter((x) => x !== id),
    };
    next.required = next.required.filter((id) => next.include.includes(id));
    onChange(next);
  }
  const group = open ?? "include",
    other = group === "include" ? "exclude" : "include";
  const query = normalizeIngredient(filter);
  const visible = ingredients.filter((ingredient) =>
    normalizeIngredient(ingredient.name).includes(query),
  );
  return (
    <dialog
      ref={dialog}
      className="ingredient-dialog"
      onCancel={onClose}
      onClose={() => {
        setFilter("");
        onClose();
      }}
      aria-labelledby="picker-heading"
    >
      <div className="dialog-top">
        <div>
          <h2 id="picker-heading">
            {group === "include" ? "Что есть в наличии?" : "Что исключить?"}
          </h2>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Закрыть список"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <p className="muted">
        Отметьте продукты. Выбрано{" "}
        {selection.include.length + selection.exclude.length} из {MAX_PRODUCTS}.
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
                disabled={
                  opposite ||
                  (!checked &&
                    selection.include.length + selection.exclude.length >=
                      MAX_PRODUCTS)
                }
                onChange={(e) => toggle(i.id, e.target.checked)}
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
        <button type="button" className="button primary" onClick={onClose}>
          Готово
        </button>
      </div>
    </dialog>
  );
}
export function IngredientGroups({
  ingredients,
  selection,
  onChange,
  onOpen,
}: {
  ingredients: IngredientRef[];
  selection: Selection;
  onChange: (value: Selection) => void;
  onOpen: (group: "include" | "exclude") => void;
}) {
  const byId = new Map(ingredients.map((i) => [i.id, i.name]));
  function remove(id: string, group: "include" | "exclude") {
    onChange({
      ...selection,
      [group]: selection[group].filter((x) => x !== id),
      required: selection.required.filter((x) => x !== id),
    });
  }
  return (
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
                      onClick={() => remove(id, group)}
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
            onClick={() => onOpen(group)}
          >
            + Выбрать из списка
          </button>
        </section>
      ))}
    </div>
  );
}
