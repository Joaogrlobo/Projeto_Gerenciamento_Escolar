import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

// Precisa ser a mesma versão do user-service (PRIVACY_POLICY_VERSION): é ela que fica gravada no aceite.
export const PRIVACY_POLICY_VERSION = '1.0';
const DPO_EMAIL = import.meta.env.VITE_DPO_EMAIL || '';

const DATA_TABLE = [
  ['Conta de acesso', 'Nome, e-mail, perfil, senha (guardada só como hash bcrypt) e, se usar, o vínculo com a conta Google', 'Login e segurança do acesso', 'Execução de contrato (art. 7º, V) e consentimento no cadastro público (art. 7º, I)'],
  ['Cadastro do aluno', 'Nome, matrícula, data de nascimento, endereço, telefone, e-mail e turma', 'Matrícula, comunicação com a família e gestão escolar', 'Execução de contrato (art. 7º, V) e obrigação legal (art. 7º, II)'],
  ['Responsáveis', 'Nome, e-mail, telefone e parentesco', 'Avisos sobre notas, frequência e eventos', 'Execução de contrato (art. 7º, V)'],
  ['Vida acadêmica', 'Matrículas, notas, médias, frequência e histórico', 'Acompanhamento pedagógico e emissão de histórico escolar', 'Obrigação legal (art. 7º, II)'],
  ['Documentos', 'RG, CPF, certidões, comprovantes e laudos enviados à secretaria', 'Comprovação exigida na matrícula', 'Obrigação legal (art. 7º, II); laudos como dado sensível de saúde (art. 11, II, a)'],
  ['Registros de acesso', 'Quem consultou, exportou, alterou ou anonimizou dados de um aluno e quando', 'Segurança e prestação de contas', 'Legítimo interesse e art. 37 da LGPD'],
];

export default function PrivacyPolicyPage() {
  const { token } = useAuth();
  return <main className="policy-page">
    <article className="panel policy-card">
      <p className="eyebrow">SCHOOLFLOW · LGPD</p>
      <h1>Política de Privacidade</h1>
      <p className="muted">Versão {PRIVACY_POLICY_VERSION}. Esta política explica quais dados pessoais o SchoolFlow trata, por quê e como você exerce seus direitos previstos na Lei nº 13.709/2018 (LGPD).</p>

      <h2>Quem trata os dados</h2>
      <p>A escola que usa o SchoolFlow é a <strong>controladora</strong> dos dados: ela decide o que é coletado e para quê. O SchoolFlow é a ferramenta que a escola usa para isso. Dúvidas e pedidos podem ser enviados ao encarregado pelo tratamento de dados da escola{DPO_EMAIL ? <> pelo e-mail <a href={`mailto:${DPO_EMAIL}`}>{DPO_EMAIL}</a></> : ', pelo contato informado na secretaria'}.</p>

      <h2>Quais dados tratamos e com qual base legal</h2>
      <div className="table-scroll"><table>
        <thead><tr><th>Categoria</th><th>Dados</th><th>Finalidade</th><th>Base legal</th></tr></thead>
        <tbody>{DATA_TABLE.map(([category, data, purpose, basis]) => <tr key={category}>
          <td><strong>{category}</strong></td><td className="cell-wrap">{data}</td><td className="cell-wrap">{purpose}</td><td className="cell-wrap">{basis}</td>
        </tr>)}</tbody>
      </table></div>
      <p>Dados de crianças e adolescentes são tratados no seu melhor interesse (art. 14). O cadastro de alunos é feito pela secretaria, com autorização dos pais ou responsáveis no contrato de matrícula.</p>

      <h2>Quem acessa</h2>
      <ul>
        <li><strong>Secretaria e administração:</strong> cadastro completo, documentos e exportações.</li>
        <li><strong>Professores:</strong> só o necessário para a aula: nome, matrícula e turma. Telefone e e-mail aparecem mascarados, e endereço e data de nascimento ficam ocultos.</li>
        <li><strong>Alunos e responsáveis:</strong> apenas os próprios dados e os dos alunos vinculados ao seu e-mail confirmado.</li>
      </ul>
      <p>Toda consulta à ficha de um aluno, exportação, alteração, download de documento e anonimização fica registrada com quem fez e quando. A administração pode consultar esse registro.</p>

      <h2>Segurança</h2>
      <p>O acesso exige login com token JWT de validade curta. Senhas nunca são guardadas em texto: ficam como hash bcrypt. Cada perfil só alcança o que precisa, e o tráfego em produção passa por HTTPS. O sistema usa o armazenamento local do navegador só para manter a sessão e um cookie temporário de segurança durante o login com Google. Não há cookies de rastreamento nem de publicidade.</p>

      <h2>Por quanto tempo guardamos</h2>
      <p>A conta de acesso fica ativa enquanto houver vínculo com a escola ou até você pedir a exclusão. O histórico escolar (notas, frequência e conclusão) é mantido pela escola pelo prazo exigido pela legislação educacional, mesmo após a exclusão da conta (art. 16, I). Quando um aluno é anonimizado, o cadastro deixa de identificá-lo, e os responsáveis, documentos e notificações dele são apagados.</p>

      <h2>Seus direitos (art. 18)</h2>
      <ul>
        <li><strong>Confirmação e acesso:</strong> veja seus dados em <em>Privacidade e meus dados</em>, depois de entrar.</li>
        <li><strong>Portabilidade:</strong> baixe uma cópia dos seus dados em JSON na mesma tela.</li>
        <li><strong>Correção:</strong> peça à secretaria a atualização do cadastro.</li>
        <li><strong>Eliminação:</strong> alunos e responsáveis excluem a própria conta na mesma tela. Para anonimizar o cadastro escolar de um aluno, faça o pedido à secretaria.</li>
        <li><strong>Revogação do consentimento:</strong> excluir a conta encerra o tratamento baseado no consentimento.</li>
        <li><strong>Reclamação:</strong> você também pode procurar a Autoridade Nacional de Proteção de Dados (ANPD).</li>
      </ul>

      <h2>Compartilhamento</h2>
      <p>Os dados não são vendidos nem cedidos para publicidade. Eles só circulam entre os serviços internos do sistema e no envio de e-mails da própria escola (avisos, confirmação de e-mail e recuperação de senha).</p>

      <div className="form-actions">
        <Link className="button button-secondary button-link" to={token ? '/meus-dados' : '/register'}>{token ? 'Ir para meus dados' : 'Voltar ao cadastro'}</Link>
        <Link className="button button-quiet button-link" to={token ? '/' : '/login'}>{token ? 'Início' : 'Entrar'}</Link>
      </div>
    </article>
  </main>;
}
