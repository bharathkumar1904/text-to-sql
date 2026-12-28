import sqlite3
from pathlib import Path

DB = Path(__file__).parent / "demo.db"
if DB.exists():
    DB.unlink()

conn = sqlite3.connect(DB)
conn.executescript("""
CREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT, age INTEGER, major TEXT, gpa REAL);
CREATE TABLE courses (id INTEGER PRIMARY KEY, title TEXT, credits INTEGER, department TEXT);
CREATE TABLE enrollments (id INTEGER PRIMARY KEY, student_id INTEGER, course_id INTEGER, grade TEXT);

INSERT INTO students VALUES
 (1,'Alice',20,'Computer Science',3.8),(2,'Bob',21,'Math',3.2),
 (3,'Charlie',19,'Computer Science',3.9),(4,'Diana',22,'Physics',3.5),(5,'Eve',20,'Math',2.9);
INSERT INTO courses VALUES
 (1,'Intro to SQL',3,'Computer Science'),(2,'Linear Algebra',4,'Math'),
 (3,'Mechanics',4,'Physics'),(4,'Machine Learning',3,'Computer Science');
INSERT INTO enrollments VALUES
 (1,1,1,'A'),(2,1,4,'A'),(3,2,2,'B'),(4,3,1,'A'),(5,3,4,'B'),(6,4,3,'A'),(7,5,2,'C');
""")
conn.commit()
conn.close()
print("Created", DB)