from django.urls import path
from . import views

urlpatterns = [path("", views.home, name="home"), path("entrar/", views.login, name="login"),
               path("estoque/", views.stock, name="stock"),
               path("senha/", views.login, {"change_password": True}, name="password"),
               path("solicitar/", views.register, name="register"), path("sair/", views.logout, name="logout"),
               path("aprovar/<uuid:account>/", views.approve, name="approve"), path("api/health", views.health)]
