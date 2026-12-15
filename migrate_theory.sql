-- Миграция: Создание структуры курса "Математика 5 класс"

-- Часть 1: Натуральные числа (paragraphs 1-14)
INSERT INTO theory_folders (name, parent_id) VALUES 
('Натуральные числа', NULL),
('Глава 1. Натуральные числа', (SELECT id FROM theory_folders WHERE name='Натуральные числа')),
('§ 1. Как решать задачу', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 2. Натуральные числа и число нуль', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 3. Сравнение натуральных чисел', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 4. Точка, прямая, луч, отрезок', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 5. Измерение отрезков', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 6. Координатный луч', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 7. Округление чисел', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные число)),
('§ 8. Сложение и вычитание', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 9. Умножение и деление', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 10. Степень числа', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 11. Деление с остатком', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные число)),
('§ 12. Делители и кратные. НОД и НОК', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа'));

-- Часть 1: параграфы 14-16
INSERT INTO theory_folders (name, parent_id) VALUES 
('§ 13. Признаки делимости', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 14. Простые и составные числа', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа')),
('§ 15. Выражения с буквами', (SELECT id FROM theory_folders WHERE name='Глава 1. Натуральные числа'));

-- Часть 2: Дроби и геометрия
INSERT INTO theory_folders (name, parent_id) VALUES 
('Обыкновенные дроби', NULL),
('Глава 2. Обыкновенные дроби', (SELECT id FROM theory_folders WHERE name='Обыкновенные дроби')),
('§ 17. Обыкновенные дроби', (SELECT id FROM theory_folders WHERE name='Глава 2. Обыкновенные дроби'));