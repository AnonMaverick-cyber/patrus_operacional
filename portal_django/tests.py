from uuid import uuid4
from django.db import connection
from django.test import Client, TransactionTestCase
from portal_django.views import HASHER
from portal_django.bootstrap import initialize


class AccessFlow(TransactionTestCase):
    def test_register_approve_and_sign_in(self):
        # Django's runner creates and drops a separate database for this test.
        self.assertTrue(connection.settings_dict["NAME"].startswith("test_"))
        password = "Acesso!Seguro123"
        admin = uuid4()
        self.assertTrue(initialize("Administrador Inicial", "inicial@patrus.com.br"))
        with self.assertRaisesRegex(ValueError, "schema vazio"):
            initialize("Administrador Inicial", "inicial@patrus.com.br")
        with connection.cursor() as cur:
            cur.execute("SELECT id FROM branches WHERE code='SSA'")
            branch = cur.fetchone()[0]
            cur.execute('''INSERT INTO users(id,name,email,username,"branchId",role,"passwordHash","mustChangePassword","updatedAt")
                VALUES(%s,'Admin','admin@patrus.com.br','admin',%s,'ADMIN',%s,false,now())''', [admin,branch,HASHER.hash(password)])
        client = Client(enforce_csrf_checks=True)
        def post(path, data):
            return client.post(path, {**data, "csrfmiddlewaretoken":client.cookies["csrftoken"].value})
        client.get("/solicitar/")
        self.assertEqual(client.post("/solicitar/", {}).status_code,403)
        response = post("/solicitar/", {"name":"Pessoa Teste","email":"novo@patrus.com.br","branch":"SSA",
            "registration":"123","position":"Conferente","department":"Operação","password":password})
        self.assertEqual(response.status_code,302)
        client.get("/entrar/")
        self.assertContains(post("/entrar/",{"username":"novo","password":password}),"Credenciais inválidas")
        self.assertEqual(post("/entrar/",{"username":"admin","password":password}).status_code,302)
        self.assertContains(client.get("/"), "Pessoa Teste")
        self.assertContains(client.get("/"), "Dashboard operacional")
        with connection.cursor() as cur:
            cur.execute("""INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at)
                VALUES(%s,'teste-painel','{"E":"DOC-987","BB":"V/01","G":"RPS","AI":"2"}',now())""", [branch])
        self.assertContains(client.get("/operacional/documentos", {"trip":"V/01","filter":"rps"}), "DOC-987")
        self.assertNotContains(client.get("/operacional/documentos", {"filter":"cte"}), "DOC-987")
        docks = "/operacional/docas"
        self.assertContains(client.get(docks), "Cadastrar doca")
        create = {"action":"create","name":"Doca 01"}
        self.assertEqual(post(docks,create).status_code,302)
        self.assertEqual(post(docks,create).status_code,409)
        with connection.cursor() as cur:
            cur.execute("SELECT id FROM ssa_docks WHERE name='Doca 01'")
            dock_id = cur.fetchone()[0]
        dock = f"{docks}/{dock_id}"
        update = {"action":"update","previous":"available","status":"maintenance"}
        self.assertEqual(post(dock,{"action":"reserve","trip":"V/01","note":"Agendada"}).status_code,302)
        self.assertContains(client.get(docks),"Reservada · Viagem V/01")
        self.assertEqual(post(dock,update).status_code,409)
        with connection.cursor() as cur:
            cur.execute("SELECT id FROM ssa_dock_reservations WHERE dock_id=%s",[dock_id])
            reservation = cur.fetchone()[0]
        self.assertEqual(post(dock,{"action":"cancel","reservation":str(reservation),"note":"Mudança de agenda"}).status_code,302)
        self.assertEqual(post(dock,update).status_code,302)
        self.assertEqual(post(dock,update).status_code,409)
        self.assertEqual(client.get("/operacional/documentos", {"page":"-1"}).status_code, 400)
        self.assertContains(client.get("/entrar/"), "login-story")
        self.assertEqual(client.get("/visual/portal-polish.css").status_code, 200)
        self.assertContains(client.get("/estoque/"), "Nenhum saldo")
        with connection.cursor() as cur:
            cur.execute("SELECT id FROM users WHERE username='novo'")
            user_id = cur.fetchone()[0]
        self.assertEqual(post(f"/aprovar/{user_id}/",{"role":"OPERATOR"}).status_code,302)
        self.assertEqual(post("/sair/",{}).status_code,302)
        client.get("/entrar/")
        self.assertEqual(post("/entrar/",{"username":"novo","password":password}).status_code,302)
        self.assertContains(client.get("/"), "Pessoa Teste")
        self.assertEqual(post(f"/aprovar/{admin}/",{"role":"OPERATOR"}).status_code,403)
        self.assertEqual(post(docks,create).status_code,403)
        with connection.cursor() as cur:
            cur.execute('''UPDATE users SET "mustChangePassword"=true,
                "temporaryExpiresAt"=now()+interval '1 hour' WHERE id=%s''', [user_id])
        self.assertEqual(client.get("/").status_code,302)
        result = post("/entrar/",{"username":"novo","password":password})
        self.assertEqual(result.url,"/senha/")
        self.assertEqual(post("/senha/",{"username":"novo","password":password,
                                        "new_password":"Senha!Definitiva123"}).url,"/entrar/")
        self.assertEqual(post("/entrar/",{"username":"novo","password":"Senha!Definitiva123"}).url,"/")
