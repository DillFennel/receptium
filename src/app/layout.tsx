import type { Metadata } from "next";
import Link from "next/link";
import { Navigation } from "../components/navigation.tsx";
import "./globals.css";
import "./kitchen.css";
export const metadata: Metadata = {
  icons: {
    icon: "/chef-cat-logo.png",
    apple: "/chef-cat-logo.png",
  },
  title: {
    default: "Рецептиум — что приготовить из того, что есть",
    template: "%s · Рецептиум",
  },
  description:
    "Подберите рецепт из имеющихся продуктов. Исключайте ненужное, выбирайте обязательные ингредиенты и находите блюда с минимальными докупками.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" data-scroll-behavior="smooth">
      <body>
        <a href="#main" className="skip-link">
          Перейти к содержимому
        </a>
        <Navigation />
        <main id="main" className="main-container">
          {children}
        </main>
        <footer className="site-footer">
          <div>
            <Link href="/" className="footer-brand">
              Рецептиум
            </Link>
          </div>
          <div>
            <Link href="/recipes">Все рецепты</Link>
            <Link href="/favorites">Моё избранное</Link>
            <a href="https://github.com/DillFennel">GitHub · DillFennel</a>
            <a href="https://github.com/jrHoly">GitHub · jrHoly</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
