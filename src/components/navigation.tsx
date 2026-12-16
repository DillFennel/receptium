"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Navigation() {
  const path = usePathname();
  const active = path === "/recipes/search" ? "/" : "/" + path.split("/")[1];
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
            ["/", "Подобрать"],
            ["/recipes", "Каталог"],
            ["/favorites", "Избранное"],
          ].map(([href, label]) => (
            <Link
              key={href}
              href={href}
              aria-current={active === href ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
