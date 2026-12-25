
# github

```shell
# Github 加速下载
bun github.ts https://exmple.com

# Github 代理
bun github-net.ts on # 开启
bun github-net.ts off # 关闭
bun github-net.ts status # 查看状态
```


# powershell

```ps1
function github { bun C:\devhub\github.ts @args }
function github-net { bun C:\devhub\github-net.ts @args }
```