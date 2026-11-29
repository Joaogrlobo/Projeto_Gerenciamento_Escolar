// Portal do aluno/responsável: resumo e detalhes acadêmicos apenas dos alunos vinculados ao e-mail.
const repository = require('../repositories/history.repository');
const history = require('./history.service');
const { linkedStudents, assertLinkedStudent } = require('./linked-students.service');
const { BadRequestError } = require('../errors/AppError');
const {
    validId,
    parseAcademicYear,
    currentYear,
    attendanceSummary,
    round2
} = require('../utils/academic');

async function listStudents(req) {
    const year = parseAcademicYear(req.query.academic_year, currentYear());
    const students = (await linkedStudents(req)).filter(student => validId(student?.id));
    if (!students.length) return [];
    const ids = students.map(student => Number(student.id));
    const [averages, attendance] = await Promise.all([
        repository.yearAverages(ids, year),
        repository.yearAttendance(ids, year)
    ]);
    return students.map(student => {
        const average = averages.find(row => Number(row.student_id) === Number(student.id));
        return {
            student,
            academic_year: year,
            average: average ? round2(average.average) : null,
            attendance: attendanceSummary(attendance.find(row => Number(row.student_id) === Number(student.id)))
        };
    });
}

async function getStudent(req, studentId) {
    if (!validId(studentId)) throw new BadRequestError('student_id inválido');
    const year = parseAcademicYear(req.query.academic_year, currentYear());
    const student = await assertLinkedStudent(req, studentId);
    const id = Number(student.id);
    const [studentHistory, grades, attendance, averages, yearAttendance] = await Promise.all([
        history.buildHistory(student, req.headers.authorization),
        repository.recentGrades(id, 20),
        repository.recentAttendance(id, 30),
        repository.yearAverages([id], year),
        repository.yearAttendance([id], year)
    ]);
    return {
        student,
        academic_year: year,
        history: studentHistory,
        recent_grades: grades.map(grade => ({
            ...grade,
            value: Number(grade.value),
            weight: Number(grade.weight)
        })),
        recent_attendance: attendance,
        attendance: attendanceSummary(yearAttendance[0]),
        average: averages[0] ? round2(averages[0].average) : null
    };
}

module.exports = { listStudents, getStudent };
