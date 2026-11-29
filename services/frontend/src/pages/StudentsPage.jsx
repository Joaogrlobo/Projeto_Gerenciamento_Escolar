import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { canWrite } from '../auth/permissions';
import { CrudPage } from '../components/CrudPage';
import { ExportButtons, todayISO } from '../components/common';

const studentFields = [
  { name: 'registration', label: 'Matrícula', required: true },
  { name: 'name', label: 'Nome completo', required: true },
  { name: 'email', label: 'E-mail do aluno', type: 'email', placeholder: 'Usado para o aluno acessar o portal' },
  { name: 'birth_date', label: 'Data de nascimento', type: 'date' },
  { name: 'address', label: 'Endereço' },
  { name: 'contact', label: 'Contato' },
  { name: 'class_name', label: 'Turma' },
];

export default function StudentsPage() {
  const { user } = useAuth();
  const [exportError, setExportError] = useState('');
  const canExport = canWrite(user, 'studentsExport');
  return <CrudPage
    title="Alunos"
    endpoint="/api/students"
    fields={studentFields}
    columns={['registration', 'name', 'email', 'birth_date', 'class_name', 'contact']}
    canEdit={canWrite(user, 'students')}
    canDelete={canWrite(user, 'studentsDelete')}
    paginated
    extraError={exportError}
    headerActions={canExport ? ({ query }) => <ExportButtons path="/api/students/export" params={{ q: query }} filename={`alunos-${todayISO()}`} onError={setExportError} /> : null}
    extraRowActions={(record) => <Link className="text-button" to={`/students/${encodeURIComponent(record.id)}`}>Ficha</Link>}
  />;
}
