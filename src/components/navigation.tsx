"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { ensureSession } from "../client/api.ts";
export function Navigation() {
  const path = usePathname();
  useEffect(() => {
    void ensureSession().catch(() => {});
  }, []);
  const active =
    path === "/" || path === "/recipes/search"
      ? "find"
      : path === "/favorites"
        ? "favorites"
        : "catalog";
  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand" aria-label="Рецептиум — главная">
          <img
            className="brand-mark"
            src="/chef-cat-logo.png"
            alt=""
            width={76}
            height={76}
          />
          <span>Рецептиум</span>
        </Link>
        <nav aria-label="Основная навигация">
          {[
            ["find", "/", "Подобрать"],
            ["catalog", "/recipes", "Каталог"],
            ["favorites", "/favorites", "Избранное"],
          ].map(([key, href, label]) => (
            <Link
              key={key}
              href={href}
              aria-current={active === key ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
