import re
from django import forms

class Registration(forms.Form):
    name = forms.CharField(label="Nome completo", min_length=3, max_length=120)
    email = forms.EmailField(label="E-mail corporativo", max_length=200)
    registration = forms.CharField(label="Matrícula", max_length=120)
    branch = forms.CharField(label="Código da filial", max_length=120)
    department = forms.CharField(label="Setor", max_length=120)
    position = forms.CharField(label="Cargo", max_length=120)
    password = forms.CharField(label="Crie sua senha", min_length=12, max_length=128, strip=False,
                               widget=forms.PasswordInput(attrs={"autocomplete":"new-password"}),
                               help_text="Use maiúscula, minúscula, número e símbolo.")

    def clean_password(self):
        value = self.cleaned_data["password"]
        if not all(re.search(pattern, value) for pattern in ("[a-z]", "[A-Z]", "[0-9]", "[^a-zA-Z0-9]")):
            raise forms.ValidationError(self.fields["password"].help_text)
        return value

class Login(forms.Form):
    username = forms.CharField(label="Usuário ou e-mail", max_length=200, widget=forms.TextInput(attrs={"autocomplete":"username"}))
    password = forms.CharField(label="Senha", max_length=128, strip=False, widget=forms.PasswordInput(attrs={"autocomplete":"current-password"}))
    code = forms.RegexField(label="Código do autenticador (se habilitado)", regex=r"^\d{6}$", required=False)


class PasswordChange(Login):
    new_password = forms.CharField(label="Nova senha", min_length=12, max_length=128, strip=False,
                                   widget=forms.PasswordInput(attrs={"autocomplete":"new-password"}))

    def clean_new_password(self):
        value = self.cleaned_data["new_password"]
        if value == self.cleaned_data.get("password") or not all(
            re.search(p, value) for p in ("[a-z]", "[A-Z]", "[0-9]", "[^a-zA-Z0-9]")
        ):
            raise forms.ValidationError("Escolha uma nova senha com maiúscula, minúscula, número e símbolo.")
        return value
