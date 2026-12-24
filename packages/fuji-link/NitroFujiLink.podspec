require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

# The Bluetooth LE link to the remote (CoreBluetooth) and the direct USB link to
# the camera (ImageCaptureCore), as Swift Hybrid Objects. The Android
# side (android/) implements the same spec in Kotlin.
Pod::Spec.new do |s|
  s.name         = "NitroFujiLink"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://github.com/angelo-hub/fuji-recipe-sync"
  s.license      = package["license"]
  s.authors      = "Fuji Recipe Sync contributors"

  s.platforms    = { :ios => 16.0 }
  s.source       = { :git => "https://github.com/angelo-hub/fuji-recipe-sync.git", :tag => "#{s.version}" }

  s.source_files = [
    "ios/**/*.{swift}",
  ]
  s.frameworks = "CoreBluetooth", "ImageCaptureCore"

  s.pod_target_xcconfig = {
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
    "DEFINES_MODULE" => "YES",
    "SWIFT_OBJC_INTEROP_MODE" => "objcxx",
  }

  load 'nitrogen/generated/ios/NitroFujiLink+autolinking.rb'
  add_nitrogen_files(s)

  s.dependency 'React-jsi'
  s.dependency 'React-callinvoker'
  install_modules_dependencies(s)
end
