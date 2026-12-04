from django.urls import path
from django.conf import settings
from django.views.static import serve
from . import views
from .docks import docks

urlpatterns = [path("", views.home, name="home"), path("entrar/", views.login, name="login"),
               path("estoque/", views.stock, name="stock"),
               path("operacional/dashboard", views.home),
               path("operacional/docas", docks, name="docks"),
               path("operacional/docas/<uuid:dock>", docks, name="dock"),
               path("operacional/documentos", views.documents, name="documents"),
               path("senha/", views.login, {"change_password": True}, name="password"),
               path("solicitar/", views.register, name="register"), path("sair/", views.logout, name="logout"),
               path("aprovar/<uuid:account>/", views.approve, name="approve"), path("api/health", views.health)]

web = settings.ROOT / "apps/web"
for sheet in ("design-tokens", "style", "readability", "completion", "control-tower",
              "responsive-system", "portal-polish", "dashboard-planning"):
    directory = web / "src/ssa" if sheet == "dashboard-planning" else web / "src"
    urlpatterns.append(path(f"visual/{sheet}.css", serve, {"document_root":directory, "path":f"{sheet}.css"}))
for logo in ("patrus-logo.png", "patrus-symbol.png"):
    urlpatterns.append(path(logo, serve, {"document_root":web / "public", "path":logo}))
