-- KIRYL_MATH · Grade 5 curriculum folders. Idempotent; original textbook PDFs are not copied.
do $$
declare
  root_id uuid;
  chapter_id uuid;
  item record;
begin
  select id into root_id from public.theory_folders
   where parent_id is null and lower(trim(name)) = '5 класс' limit 1;
  if root_id is null then
    insert into public.theory_folders(parent_id,name) values (null,'5 класс') returning id into root_id;
  end if;
  select id into chapter_id from public.theory_folders where parent_id=root_id and name='Глава 1. Натуральные числа' limit 1;
  if chapter_id is null then insert into public.theory_folders(parent_id,name) values (root_id,'Глава 1. Натуральные числа') returning id into chapter_id; end if;
  select id into chapter_id from public.theory_folders where parent_id=root_id and name='Глава 2. Выражения. Уравнения' limit 1;
  if chapter_id is null then insert into public.theory_folders(parent_id,name) values (root_id,'Глава 2. Выражения. Уравнения') returning id into chapter_id; end if;
  select id into chapter_id from public.theory_folders where parent_id=root_id and name='Глава 3. Обыкновенные дроби' limit 1;
  if chapter_id is null then insert into public.theory_folders(parent_id,name) values (root_id,'Глава 3. Обыкновенные дроби') returning id into chapter_id; end if;
  for item in select * from (values
    (1, 1, 'Как решать задачу'),
    (1, 2, 'Натуральные числа и число нуль. Чтение и запись натуральных чисел'),
    (1, 3, 'Сравнение натуральных чисел'),
    (1, 4, 'Точка, прямая, луч, отрезок, плоскость'),
    (1, 5, 'Измерение отрезков. Длина отрезка'),
    (1, 6, 'Изображение натуральных чисел на координатном луче'),
    (1, 7, 'Округление натуральных чисел'),
    (1, 8, 'Сложение и вычитание натуральных чисел'),
    (1, 9, 'Умножение и деление натуральных чисел'),
    (1, 10, 'Степень числа с натуральным показателем'),
    (1, 11, 'Деление с остатком'),
    (1, 12, 'Делители числа. Кратные числа. Наибольший общий делитель и наименьшее общее кратное'),
    (1, 13, 'Признаки делимости'),
    (1, 14, 'Простые и составные числа. Разложение числа на простые множители'),
    (2, 15, 'Числовые выражения'),
    (2, 16, 'Выражения с переменными'),
    (2, 17, 'Уравнение'),
    (2, 18, 'Формулы'),
    (2, 19, 'Решение задач с помощью уравнений'),
    (2, 20, 'Угол. Измерение и построение углов'),
    (3, 1, 'Дробные числа. Обыкновенные дроби'),
    (3, 2, 'Деление и дроби. Основное свойство дроби'),
    (3, 3, 'Правильные и неправильные дроби. Смешанные числа'),
    (3, 4, 'Сравнение дробных чисел'),
    (3, 5, 'Сложение и вычитание обыкновенных дробей'),
    (3, 6, 'Сложение и вычитание смешанных чисел'),
    (3, 7, 'Умножение дробных чисел'),
    (3, 8, 'Деление дробных чисел'),
    (3, 9, 'Задачи на все действия с дробными числами'),
    (3, 10, 'Задачи на применение дробей'),
    (3, 11, 'Параллельные и перпендикулярные прямые'),
    (3, 12, 'Ломаная. Многоугольник. Периметр многоугольника'),
    (3, 13, 'Площадь. Единицы измерения площади'),
    (3, 14, 'Площадь прямоугольного треугольника и некоторых видов многоугольников'),
    (3, 15, 'Среднее арифметическое'),
    (3, 16, 'Линейные и столбчатые диаграммы'),
    (3, 17, 'Прямоугольный параллелепипед. Куб'),
    (3, 18, 'Объём. Единицы измерения объёма. Объём прямоугольного параллелепипеда')
  ) as curriculum(chapter_no, paragraph_no, lesson_title) loop
    select id into chapter_id from public.theory_folders
      where parent_id=root_id and name=case item.chapter_no
        when 1 then 'Глава 1. Натуральные числа'
        when 2 then 'Глава 2. Выражения. Уравнения'
        else 'Глава 3. Обыкновенные дроби' end limit 1;
    if not exists (select 1 from public.theory_folders where parent_id=chapter_id
                   and name = ('§ ' || item.paragraph_no::text || '. ' || item.lesson_title)) then
      insert into public.theory_folders(parent_id,name)
      values (chapter_id, '§ ' || item.paragraph_no::text || '. ' || item.lesson_title);
    end if;
  end loop;
end $$;
