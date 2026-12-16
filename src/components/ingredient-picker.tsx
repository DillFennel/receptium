"use client";
import { useState } from "react";
import {
  hasIngredient,
  MAX_PRODUCTS,
  normalizeIngredient,
  cleanSelection,
  type Ingredient,
  type IngredientSelection,
} from "../lib/types.ts";

type Group = "include" | "exclude";
type PickerProps = {
  ingredients: Ingredient[];
  selection: IngredientSelection;
  onChange: (selection: IngredientSelection) => void;
};

function openDialog(dialog: HTMLDialogElement | null) {
  dialog?.showModal();
}

export function IngredientPicker({
  ingredients,
  selection,
  onChange,
}: PickerProps) {
  const [group, setGroup] = useState<Group | null>(null);
  const [filter, setFilter] = useState("");
  const count = selection.include.length + selection.exclude.length;
  const query = normalizeIngredient(filter);
  const visible = group
    ? ingredients.filter(
        (item) =>
          item.normalized_name.includes(query) ||
          item.aliases.some((name) => name.includes(query)),
      )
    : [];

  function toggle(key: keyof IngredientSelection, ingredient: Ingredient) {
    const list = selection[key];
    const next = { ...selection };
    next[key] = hasIngredient(list, ingredient)
      ? list.filter((item) => item.id !== ingredient.id)
      : [...list, ingredient];
    onChange(cleanSelection(next));
  }

  function productGroup(key: Group) {
    const include = key === "include";
    const items = selection[key];
    const title = include ? "Есть в наличии" : "Исключить";
    return (
      <section className={"ingredient-group " + key}>
        <div className="group-heading">
          <h3>{title}</h3>
          <span>{items.length}</span>
        </div>
        {items.length ? (
          <ul className="ingredient-chips">
            {items.map((item) => (
              <li key={item.id}>
                <div>
                  <span>{item.name}</span>
                  <button
                    type="button"
                    onClick={() => toggle(key, item)}
                    aria-label={`Убрать ${item.name} из ${include ? "имеющихся" : "исключений"}`}
                  >
                    ×
                  </button>
                </div>
                {include && (
                  <label className="required-check">
                    <input
                      type="checkbox"
                      checked={hasIngredient(selection.required, item)}
                      onChange={() => toggle("required", item)}
                    />
                    Обязательно в рецепте
                  </label>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-group">
            {include
              ? "Добавьте продукты, которые уже есть дома."
              : "Добавьте продукты, которых не должно быть в блюде."}
          </p>
        )}
        <button
          type="button"
          className="add-ingredient"
          onClick={() => setGroup(key)}
        >
          + Выбрать из списка
        </button>
      </section>
    );
  }

  return (
    <>
      <div className="ingredient-groups">
        {productGroup("include")}
        {productGroup("exclude")}
      </div>
      {group && (
        <dialog
          ref={openDialog}
          className="ingredient-dialog"
          aria-labelledby="picker-heading"
          onClose={() => {
            setGroup(null);
            setFilter("");
          }}
        >
          <div className="dialog-top">
            <h2 id="picker-heading">
              {group === "include" ? "Что есть в наличии?" : "Что исключить?"}
            </h2>
            <form method="dialog">
              <button className="icon-button" aria-label="Закрыть список">
                ×
              </button>
            </form>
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
            {!visible.length && (
              <p role="status">
                Ничего не найдено. Попробуйте другое название.
              </p>
            )}
            {visible.map((item) => {
              const checked = hasIngredient(selection[group], item);
              const excluded =
                group === "include" && hasIngredient(selection.exclude, item);
              const moving =
                group === "exclude" && hasIngredient(selection.include, item);
              const full = count >= MAX_PRODUCTS && !checked && !moving;
              return (
                <label key={item.id} className="ingredient-option">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={excluded || full}
                    onChange={() => toggle(group, item)}
                  />
                  <span>
                    {item.name}
                    {excluded && <small>Уже исключён</small>}
                  </span>
                </label>
              );
            })}
          </div>
          <form method="dialog" className="dialog-bottom">
            <button className="button primary">Готово</button>
          </form>
        </dialog>
      )}
    </>
  );
}
